import * as fs from "node:fs/promises";
import * as os from "node:os";
import path from "node:path";

import { AUTOMATIC_PROJECT_CONFIG, normalizeConfig } from "../src/core.js";

function makeSchema() {
  return {
    optional() {
      return this;
    },
  };
}

export function makePi() {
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

export function makeContext(cwd) {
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

export async function emit(pi, name, event, ctx) {
  let result;
  for (const handler of pi.handlers.get(name) ?? []) {
    const next = await handler(event, ctx);
    if (next !== undefined) result = next;
  }
  return result;
}

export async function runCommand(pi, name, args, ctx) {
  const command = pi.commands.get(name);
  if (!command) throw new Error(`command is not registered: ${name}`);
  return command.handler(args, ctx);
}

export async function makeProject(automatic = true) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "wg-extension-test-"));
  const cwd = path.join(root, "workspace");
  const historyBase = path.join(root, "history");
  await fs.mkdir(path.join(cwd, ".omp"), { recursive: true });
  await fs.mkdir(path.join(cwd, "src"), { recursive: true });
  const raw = JSON.parse(JSON.stringify(AUTOMATIC_PROJECT_CONFIG));
  raw.lifecycle.externalArchiveRoot = historyBase;
  raw.lifecycle.autoArchiveVersionedSiblings = automatic;
  const config = normalizeConfig(raw);
  await fs.writeFile(
    path.join(cwd, ".omp", "workspace-governance.json"),
    `${JSON.stringify(config, null, 2)}\n`,
  );
  return { root, cwd, historyBase, config };
}

export async function simulateSuccessfulWrite(pi, ctx, { toolCallId, targetPath, content }) {
  const input = { path: targetPath, content };
  const before = await emit(
    pi,
    "tool_call",
    { type: "tool_call", toolCallId, toolName: "write", input },
    ctx,
  );
  if (before?.block) return { before, after: undefined };
  const absolutePath = path.resolve(ctx.cwd, targetPath);
  await fs.mkdir(path.dirname(absolutePath), { recursive: true });
  await fs.writeFile(absolutePath, content);
  const after = await emit(
    pi,
    "tool_result",
    {
      type: "tool_result",
      toolCallId,
      toolName: "write",
      input,
      content: [{ type: "text", text: `Wrote ${targetPath}` }],
      isError: false,
    },
    ctx,
  );
  return { before, after };
}
