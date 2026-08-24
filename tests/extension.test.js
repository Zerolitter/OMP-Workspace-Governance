import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import path from "node:path";
import test from "node:test";

import workspaceGovernance from "../src/index.js";
import { AUTOMATIC_PROJECT_CONFIG } from "../src/core.js";
import { listHistoryEntries } from "../src/history.js";
import {
  emit,
  makeContext,
  makePi,
  makeProject,
  simulateSuccessfulWrite,
} from "./test-helpers.js";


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

test("config errors are deduplicated until the project recovers", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "wg-config-recovery-test-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const configPath = path.join(root, ".omp", "workspace-governance.json");
  await fs.mkdir(path.dirname(configPath), { recursive: true });
  await fs.writeFile(configPath, "{not-json\n");
  const pi = makePi();
  workspaceGovernance(pi);
  const ctx = makeContext(root);
  const attempt = (toolCallId) =>
    emit(
      pi,
      "tool_call",
      {
        type: "tool_call",
        toolCallId,
        toolName: "write",
        input: { path: "src/new.js", content: "export {};\n" },
      },
      ctx,
    );

  assert.equal((await attempt("invalid-1")).block, true);
  assert.equal((await attempt("invalid-2")).block, true);
  assert.equal(ctx.notifications.length, 1);

  await fs.writeFile(configPath, `${JSON.stringify(AUTOMATIC_PROJECT_CONFIG, null, 2)}\n`);
  assert.equal(await attempt("valid"), undefined);
  await fs.writeFile(configPath, "{not-json\n");
  assert.equal((await attempt("invalid-3")).block, true);
  assert.equal(ctx.notifications.length, 2);
});

test("replacement plans are isolated between extension registrations", async (t) => {
  const project = await makeProject(false);
  t.after(() => fs.rm(project.root, { recursive: true, force: true }));
  const oldPath = path.join(project.cwd, "src", "legacy-selector.js");
  const replacementPath = path.join(project.cwd, "src", "model-selector.js");
  await fs.writeFile(oldPath, "export function legacySelector() {}\n");
  const first = makePi();
  const second = makePi();
  workspaceGovernance(first);
  workspaceGovernance(second);
  const ctx = makeContext(project.cwd);

  await first.tools.get("workspace_replacement_plan").execute(
    "isolated-plan",
    {
      replacement: "src/model-selector.js",
      supersedes: ["src/legacy-selector.js"],
      summary: "Replace the legacy selector.",
    },
    undefined,
    undefined,
    ctx,
  );
  const input = { path: "src/model-selector.js", content: "export function modelSelector() {}\n" };
  assert.equal(
    await emit(
      second,
      "tool_call",
      { type: "tool_call", toolCallId: "isolated-write", toolName: "write", input },
      ctx,
    ),
    undefined,
  );
  await fs.writeFile(replacementPath, input.content);
  assert.equal(
    await emit(
      second,
      "tool_result",
      {
        type: "tool_result",
        toolCallId: "isolated-write",
        toolName: "write",
        input,
        content: [{ type: "text", text: "written" }],
        isError: false,
      },
      ctx,
    ),
    undefined,
  );
  assert.equal(await fs.readFile(oldPath, "utf8"), "export function legacySelector() {}\n");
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

test("nearest-older mode archives only the closest prior version", async (t) => {
  const project = await makeProject();
  t.after(() => fs.rm(project.root, { recursive: true, force: true }));
  project.config.lifecycle.versionedSiblingMode = "nearest-older";
  await fs.writeFile(
    path.join(project.cwd, ".omp", "workspace-governance.json"),
    `${JSON.stringify(project.config, null, 2)}\n`,
  );
  await fs.writeFile(path.join(project.cwd, "src", "worker.v1.js"), "v1\n");
  await fs.writeFile(path.join(project.cwd, "src", "worker.v2.js"), "v2\n");
  const pi = makePi();
  workspaceGovernance(pi);

  const result = await simulateSuccessfulWrite(pi, makeContext(project.cwd), {
    toolCallId: "nearest-write",
    targetPath: "src/worker.v3.js",
    content: "v3\n",
  });
  assert.equal(result.before, undefined);
  assert.match(result.after.content.at(-1).text, /archived 1 superseded file/);
  assert.equal(await fs.readFile(path.join(project.cwd, "src", "worker.v1.js"), "utf8"), "v1\n");
  await assert.rejects(fs.access(path.join(project.cwd, "src", "worker.v2.js")));
});

test("candidate caps preserve every old version and append a warning", async (t) => {
  const project = await makeProject();
  t.after(() => fs.rm(project.root, { recursive: true, force: true }));
  project.config.lifecycle.maxCandidatesPerWrite = 1;
  await fs.writeFile(
    path.join(project.cwd, ".omp", "workspace-governance.json"),
    `${JSON.stringify(project.config, null, 2)}\n`,
  );
  await fs.writeFile(path.join(project.cwd, "src", "capped.v1.js"), "v1\n");
  await fs.writeFile(path.join(project.cwd, "src", "capped.v2.js"), "v2\n");
  const pi = makePi();
  workspaceGovernance(pi);

  const result = await simulateSuccessfulWrite(pi, makeContext(project.cwd), {
    toolCallId: "capped-write",
    targetPath: "src/capped.v3.js",
    content: "v3\n",
  });
  assert.match(result.after.content.at(-1).text, /above maxCandidatesPerWrite=1/);
  assert.equal(await fs.readFile(path.join(project.cwd, "src", "capped.v1.js"), "utf8"), "v1\n");
  assert.equal(await fs.readFile(path.join(project.cwd, "src", "capped.v2.js"), "utf8"), "v2\n");
});

test("concurrent successful writes serialize archive updates per project", async (t) => {
  const project = await makeProject();
  t.after(() => fs.rm(project.root, { recursive: true, force: true }));
  const pi = makePi();
  workspaceGovernance(pi);
  const ctx = makeContext(project.cwd);
  const writes = [
    { id: "parallel-alpha", path: "src/alpha.v2.js", old: "src/alpha.v1.js" },
    { id: "parallel-beta", path: "src/beta.v2.js", old: "src/beta.v1.js" },
  ];

  for (const write of writes) {
    await fs.writeFile(path.join(project.cwd, write.old), `${write.old}\n`);
    const input = { path: write.path, content: `${write.path}\n` };
    assert.equal(
      await emit(
        pi,
        "tool_call",
        { type: "tool_call", toolCallId: write.id, toolName: "write", input },
        ctx,
      ),
      undefined,
    );
    await fs.writeFile(path.join(project.cwd, write.path), input.content);
  }

  const results = await Promise.all(
    writes.map((write) => {
      const input = { path: write.path, content: `${write.path}\n` };
      return emit(
        pi,
        "tool_result",
        {
          type: "tool_result",
          toolCallId: write.id,
          toolName: "write",
          input,
          content: [{ type: "text", text: "written" }],
          isError: false,
        },
        ctx,
      );
    }),
  );
  assert.equal(results.length, 2);
  for (const write of writes) await assert.rejects(fs.access(path.join(project.cwd, write.old)));
  const history = await listHistoryEntries(project.cwd, project.config);
  assert.equal(history.entries.length, 2);
});

test("replacement plans reject disabled, excluded, excessive, and unsafe paths", async (t) => {
  const project = await makeProject(false);
  t.after(() => fs.rm(project.root, { recursive: true, force: true }));
  const pi = makePi();
  workspaceGovernance(pi);
  const ctx = makeContext(project.cwd);
  const plan = pi.tools.get("workspace_replacement_plan");
  const configPath = path.join(project.cwd, ".omp", "workspace-governance.json");
  const oldPath = path.join(project.cwd, "src", "old.js");
  const excludedPath = path.join(project.cwd, ".omp", "excluded.js");
  await fs.writeFile(oldPath, "old\n");
  await fs.writeFile(excludedPath, "excluded\n");

  project.config.enabled = false;
  await fs.writeFile(configPath, `${JSON.stringify(project.config, null, 2)}\n`);
  await assert.rejects(
    plan.execute(
      "disabled-plan",
      { replacement: "src/new.js", supersedes: ["src/old.js"] },
      undefined,
      undefined,
      ctx,
    ),
    /disabled/,
  );
  project.config.enabled = true;
  await fs.writeFile(configPath, `${JSON.stringify(project.config, null, 2)}\n`);

  const execute = (replacement, supersedes) =>
    plan.execute(
      "invalid-plan",
      { replacement, supersedes },
      undefined,
      undefined,
      ctx,
    );
  await assert.rejects(execute("../outside.js", ["src/old.js"]), /ordinary file inside/);
  await assert.rejects(execute(".omp/new.js", ["src/old.js"]), /excluded by policy/);
  await assert.rejects(execute("src/new.js", []), /at least one existing file/);
  await assert.rejects(
    execute("src/new.js", Array.from({ length: 6 }, () => "src/old.js")),
    /maxCandidatesPerWrite/,
  );
  await assert.rejects(execute("src/new.js", [""]), /non-empty paths/);
  await assert.rejects(execute("src/new.js", ["../outside.js"]), /outside the workspace/);
  await assert.rejects(execute("src/new.js", ["src/new.js"]), /cannot supersede itself/);
  await assert.rejects(execute("src/new.js", [".omp/excluded.js"]), /excluded by policy/);
  await assert.rejects(execute("src/new.js", ["src/missing.js"]), /not an existing regular file/);

  const staged = await execute("src/new.js", ["src/old.js", "src/old.js"]);
  assert.deepEqual(staged.details.supersedes, ["src/old.js"]);
});
