import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import path from "node:path";
import test from "node:test";

import workspaceGovernance from "../src/index.js";
import { archiveCandidates } from "../src/history.js";
import { makeContext, makePi, makeProject, runCommand } from "./test-helpers.js";

async function makeEmptyWorkspace(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "wg-command-test-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return root;
}

test("wg-init creates the requested mode and never overwrites existing policy", async (t) => {
  const cwd = await makeEmptyWorkspace(t);
  const pi = makePi();
  workspaceGovernance(pi);
  const ctx = makeContext(cwd);

  await runCommand(pi, "wg-init", "automatic workspace", ctx);
  const configPath = path.join(cwd, ".omp", "workspace-governance.json");
  const first = await fs.readFile(configPath, "utf8");
  const config = JSON.parse(first);
  assert.equal(config.enabled, true);
  assert.equal(config.lifecycle.autoArchiveVersionedSiblings, true);
  assert.equal(config.lifecycle.archiveLocation, "workspace");
  assert.match(ctx.notifications.at(-1).message, /Automatic versioned-sibling archival is enabled/);

  await runCommand(pi, "wg-init", "", ctx);
  assert.equal(await fs.readFile(configPath, "utf8"), first);
  assert.equal(ctx.notifications.at(-1).type, "warning");
  assert.match(ctx.notifications.at(-1).message, /already exists/);
});

test("enable, disable, and status commands report persisted project state", async (t) => {
  const project = await makeProject();
  t.after(() => fs.rm(project.root, { recursive: true, force: true }));
  const pi = makePi();
  workspaceGovernance(pi);
  const ctx = makeContext(project.cwd);

  await runCommand(pi, "wg-disable", "", ctx);
  assert.equal(JSON.parse(await fs.readFile(path.join(project.cwd, ".omp", "workspace-governance.json"))).enabled, false);
  await runCommand(pi, "wg-enable", "", ctx);
  assert.equal(JSON.parse(await fs.readFile(path.join(project.cwd, ".omp", "workspace-governance.json"))).enabled, true);

  await runCommand(pi, "wg-status", "", ctx);
  assert.match(ctx.notifications.at(-1).message, /enabled=true/);
  assert.match(ctx.notifications.at(-1).message, /historyEntries=0/);

  const empty = await makeEmptyWorkspace(t);
  const emptyCtx = makeContext(empty);
  await runCommand(pi, "wg-status", "", emptyCtx);
  assert.match(emptyCtx.notifications.at(-1).message, /Not configured/);
});

test("history, restore, rebuild, and prune commands complete an archive lifecycle", async (t) => {
  const project = await makeProject();
  t.after(() => fs.rm(project.root, { recursive: true, force: true }));
  const pi = makePi();
  workspaceGovernance(pi);
  const ctx = makeContext(project.cwd);
  const originalPath = path.join(project.cwd, "src", "command.v1.js");
  const replacementPath = path.join(project.cwd, "src", "command.v2.js");
  await fs.writeFile(originalPath, "export const version = 1;\n");
  await fs.writeFile(replacementPath, "export const version = 2;\n");
  const archived = await archiveCandidates({
    cwd: project.cwd,
    config: project.config,
    candidates: [{ path: originalPath, reason: "command-test" }],
    replacementPath,
  });
  assert.equal(archived.archived.length, 1, archived.warnings.join("\n"));
  const entry = archived.archived[0];

  await runCommand(pi, "wg-history", "1", ctx);
  assert.match(ctx.notifications.at(-1).message, new RegExp(entry.id));
  await runCommand(pi, "wg-rebuild-history", "", ctx);
  assert.match(ctx.notifications.at(-1).message, /Rebuilt/);
  await runCommand(pi, "wg-restore", entry.id, ctx);
  assert.equal(await fs.readFile(originalPath, "utf8"), "export const version = 1;\n");

  const metadataPath = path.join(archived.historyRoot, "entries", `${entry.id}.json`);
  const metadata = JSON.parse(await fs.readFile(metadataPath, "utf8"));
  metadata.createdAt = "2000-01-01T00:00:00.000Z";
  await fs.writeFile(metadataPath, `${JSON.stringify(metadata, null, 2)}\n`);

  await runCommand(pi, "wg-prune", "--days 1", ctx);
  assert.match(ctx.notifications.at(-1).message, /Dry run: 1 archive entries/);
  await fs.access(metadataPath);
  await runCommand(pi, "wg-prune", "--days 1 --apply", ctx);
  assert.match(ctx.notifications.at(-1).message, /Pruned 1 archive entries/);
  await assert.rejects(fs.access(metadataPath));
});

test("commands turn missing configuration and invalid arguments into user errors", async (t) => {
  const cwd = await makeEmptyWorkspace(t);
  const pi = makePi();
  workspaceGovernance(pi);
  const ctx = makeContext(cwd);

  await runCommand(pi, "wg-enable", "", ctx);
  assert.equal(ctx.notifications.at(-1).type, "error");
  assert.match(ctx.notifications.at(-1).message, /wg-init first/);
  await runCommand(pi, "wg-restore", "", ctx);
  assert.match(ctx.notifications.at(-1).message, /Usage: \/wg-restore/);
  await runCommand(pi, "wg-prune", "", ctx);
  assert.match(ctx.notifications.at(-1).message, /Usage: \/wg-prune/);
  await runCommand(pi, "wg-prune", "--days 0", ctx);
  assert.match(ctx.notifications.at(-1).message, /integer from 1 to 36500/);
});
