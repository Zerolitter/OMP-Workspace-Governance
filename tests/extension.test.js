import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import path from "node:path";
import test from "node:test";

import workspaceGovernance from "../src/index.js";
import { AUTOMATIC_PROJECT_CONFIG } from "../src/core.js";

function makeSchema() {
  return {
    optional() {
      return this;
    },
  };
}

function makePi() {
  const handlers = new Map();
  const tools = new Map();
  const commands = new Map();
  return {
    handlers,
    tools,
    commands,
    zod: {
      string: () => makeSchema(),
      array: () => makeSchema(),
      object: () => makeSchema(),
    },
    setLabel() {},
    on(name, handler) {
      const list = handlers.get(name) ?? [];
      list.push(handler);
      handlers.set(name, list);
    },
    registerTool(definition) {
      tools.set(definition.name, definition);
    },
    registerCommand(name, definition) {
      commands.set(name, definition);
    },
  };
}

function makeContext(cwd) {
  const notifications = [];
  return {
    cwd,
    notifications,
    ui: {
      notify(message, type) {
        notifications.push({ message, type });
      },
    },
  };
}

async function emit(pi, name, event, ctx) {
  let result;
  for (const handler of pi.handlers.get(name) ?? []) {
    const next = await handler(event, ctx);
    if (next !== undefined) result = next;
  }
  return result;
}

async function makeProject(automatic = true) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "wg-extension-test-"));
  const cwd = path.join(root, "workspace");
  const historyBase = path.join(root, "history");
  await fs.mkdir(path.join(cwd, ".omp"), { recursive: true });
  await fs.mkdir(path.join(cwd, "src"), { recursive: true });
  const config = JSON.parse(JSON.stringify(AUTOMATIC_PROJECT_CONFIG));
  config.lifecycle.externalArchiveRoot = historyBase;
  config.lifecycle.autoArchiveVersionedSiblings = automatic;
  await fs.writeFile(
    path.join(cwd, ".omp", "workspace-governance.json"),
    `${JSON.stringify(config, null, 2)}\n`,
  );
  return { root, cwd, historyBase };
}

test("filename policy blocks repeated public-generic namespaces", async (t) => {
  const project = await makeProject();
  t.after(() => fs.rm(project.root, { recursive: true, force: true }));
  const pi = makePi();
  workspaceGovernance(pi);
  const ctx = makeContext(project.cwd);

  const result = await emit(
    pi,
    "tool_call",
    {
      type: "tool_call",
      toolCallId: "write-1",
      toolName: "write",
      input: { path: "src/service-model-agent-agent-request.v1.py", content: "pass\n" },
    },
    ctx,
  );

  assert.equal(result.block, true);
  assert.match(result.reason, /service-model-agent-request\.v1\.py/);
});

test("successful native write archives older versioned siblings after, not before, the write", async (t) => {
  const project = await makeProject();
  t.after(() => fs.rm(project.root, { recursive: true, force: true }));
  const pi = makePi();
  workspaceGovernance(pi);
  const ctx = makeContext(project.cwd);

  const oldPath = path.join(project.cwd, "src", "worker.v1.js");
  const newPath = path.join(project.cwd, "src", "worker.v2.js");
  await fs.writeFile(oldPath, "export const version = 1;\n");

  const before = await emit(
    pi,
    "tool_call",
    {
      type: "tool_call",
      toolCallId: "write-2",
      toolName: "write",
      input: { path: "src/worker.v2.js", content: "export const version = 2;\n" },
    },
    ctx,
  );
  assert.equal(before, undefined);
  assert.equal(await fs.readFile(oldPath, "utf8"), "export const version = 1;\n");

  await fs.writeFile(newPath, "export const version = 2;\n");
  const after = await emit(
    pi,
    "tool_result",
    {
      type: "tool_result",
      toolCallId: "write-2",
      toolName: "write",
      input: { path: "src/worker.v2.js", content: "export const version = 2;\n" },
      content: [{ type: "text", text: "Wrote src/worker.v2.js" }],
      details: undefined,
      isError: false,
    },
    ctx,
  );

  await assert.rejects(fs.access(oldPath));
  assert.match(after.content.at(-1).text, /archived 1 superseded file/);
});

test("failed native writes never move the old file", async (t) => {
  const project = await makeProject();
  t.after(() => fs.rm(project.root, { recursive: true, force: true }));
  const pi = makePi();
  workspaceGovernance(pi);
  const ctx = makeContext(project.cwd);

  const oldPath = path.join(project.cwd, "src", "failed.v1.js");
  await fs.writeFile(oldPath, "export const version = 1;\n");
  await emit(
    pi,
    "tool_call",
    {
      type: "tool_call",
      toolCallId: "write-3",
      toolName: "write",
      input: { path: "src/failed.v2.js", content: "bad" },
    },
    ctx,
  );
  await emit(
    pi,
    "tool_result",
    {
      type: "tool_result",
      toolCallId: "write-3",
      toolName: "write",
      input: { path: "src/failed.v2.js", content: "bad" },
      content: [{ type: "text", text: "failed" }],
      details: undefined,
      isError: true,
    },
    ctx,
  );

  assert.equal(await fs.readFile(oldPath, "utf8"), "export const version = 1;\n");
});

test("renamed replacements use an explicit staged plan and archive after write success", async (t) => {
  const project = await makeProject(false);
  t.after(() => fs.rm(project.root, { recursive: true, force: true }));
  const pi = makePi();
  workspaceGovernance(pi);
  const ctx = makeContext(project.cwd);

  const oldPath = path.join(project.cwd, "src", "legacy-selector.js");
  const newPath = path.join(project.cwd, "src", "model-selector.js");
  await fs.writeFile(oldPath, "export function legacySelector() {}\n");

  const planTool = pi.tools.get("workspace_replacement_plan");
  const plan = await planTool.execute(
    "plan-1",
    {
      replacement: "src/model-selector.js",
      supersedes: ["src/legacy-selector.js"],
      summary: "Previous selector implementation.",
    },
    undefined,
    undefined,
    ctx,
  );
  assert.match(plan.content[0].text, /Replacement plan staged/);

  await emit(
    pi,
    "tool_call",
    {
      type: "tool_call",
      toolCallId: "write-4",
      toolName: "write",
      input: { path: "src/model-selector.js", content: "export function modelSelector() {}\n" },
    },
    ctx,
  );
  await fs.writeFile(newPath, "export function modelSelector() {}\n");
  await emit(
    pi,
    "tool_result",
    {
      type: "tool_result",
      toolCallId: "write-4",
      toolName: "write",
      input: { path: "src/model-selector.js", content: "export function modelSelector() {}\n" },
      content: [{ type: "text", text: "written" }],
      details: undefined,
      isError: false,
    },
    ctx,
  );

  await assert.rejects(fs.access(oldPath));
});

test("an unconfigured public install leaves native writes untouched", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "wg-no-config-test-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const pi = makePi();
  workspaceGovernance(pi);
  const ctx = makeContext(root);

  const result = await emit(
    pi,
    "tool_call",
    {
      type: "tool_call",
      toolCallId: "write-5",
      toolName: "write",
      input: { path: "Very-Verbose-Verbose-File.ts", content: "" },
    },
    ctx,
  );
  assert.equal(result, undefined);
});

test("an invalid opt-in config fails closed for native writes", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "wg-invalid-config-test-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.mkdir(path.join(root, ".omp"), { recursive: true });
  await fs.writeFile(path.join(root, ".omp", "workspace-governance.json"), "{not-json\n");
  const pi = makePi();
  workspaceGovernance(pi);
  const ctx = makeContext(root);

  const result = await emit(
    pi,
    "tool_call",
    {
      type: "tool_call",
      toolCallId: "write-invalid-config",
      toolName: "write",
      input: { path: "src/new.js", content: "export {};\n" },
    },
    ctx,
  );

  assert.equal(result.block, true);
  assert.match(result.reason, /is invalid/i);
});

test("enabled governance blocks writes through a symlinked directory", async (t) => {
  const project = await makeProject();
  t.after(() => fs.rm(project.root, { recursive: true, force: true }));
  const outside = path.join(project.root, "outside");
  await fs.mkdir(outside);
  try {
    await fs.symlink(
      outside,
      path.join(project.cwd, "linked"),
      process.platform === "win32" ? "junction" : "dir",
    );
  } catch (error) {
    if (error && typeof error === "object" && ["EPERM", "EACCES"].includes(error.code)) {
      t.skip("symlink creation is not available in this environment");
      return;
    }
    throw error;
  }

  const pi = makePi();
  workspaceGovernance(pi);
  const result = await emit(
    pi,
    "tool_call",
    {
      type: "tool_call",
      toolCallId: "write-symlink-escape",
      toolName: "write",
      input: { path: "linked/escape.js", content: "export {};\n" },
    },
    makeContext(project.cwd),
  );

  assert.equal(result.block, true);
  assert.match(result.reason, /symlink/);
});
