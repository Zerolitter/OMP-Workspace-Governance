import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import path from "node:path";
import test from "node:test";

import { AUTOMATIC_PROJECT_CONFIG, normalizeConfig } from "../src/core.js";
import {
  archiveCandidates,
  hashFile,
  listHistoryEntries,
  pruneHistory,
  restoreHistoryEntry,
} from "../src/history.js";

async function makeFixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "wg-history-test-"));
  const cwd = path.join(root, "workspace");
  const archiveBase = path.join(root, "archives");
  await fs.mkdir(path.join(cwd, "src"), { recursive: true });

  const raw = JSON.parse(JSON.stringify(AUTOMATIC_PROJECT_CONFIG));
  raw.lifecycle.externalArchiveRoot = archiveBase;
  const config = normalizeConfig(raw);
  return { root, cwd, archiveBase, config };
}

test("archive is copy-verified, logged with relative paths, and restorable", async (t) => {
  const fixture = await makeFixture();
  t.after(() => fs.rm(fixture.root, { recursive: true, force: true }));

  const oldPath = path.join(fixture.cwd, "src", "request.v1.py");
  const replacementPath = path.join(fixture.cwd, "src", "request.v2.py");
  await fs.writeFile(oldPath, "# @summary: Builds a request payload.\nprint('v1')\n");
  await fs.writeFile(replacementPath, "print('v2')\n");

  const result = await archiveCandidates({
    cwd: fixture.cwd,
    config: fixture.config,
    replacementPath,
    candidates: [
      {
        path: oldPath,
        reason: "auto-versioned-sibling",
        oldVersion: 1,
        newVersion: 2,
      },
    ],
  });

  assert.equal(result.archived.length, 1);
  await assert.rejects(fs.access(oldPath));

  const entry = result.archived[0];
  const archivePath = path.join(result.historyRoot, ...entry.archivePath.split("/"));
  assert.equal(await fs.readFile(archivePath, "utf8"), "# @summary: Builds a request payload.\nprint('v1')\n");
  assert.equal(await hashFile(archivePath), entry.originalSha256);

  const ledger = await fs.readFile(path.join(result.historyRoot, "HISTORY.md"), "utf8");
  assert.match(ledger, /src\/request\.v1\.py/);
  assert.match(ledger, /Builds a request payload/);
  assert.equal(ledger.includes(fixture.cwd), false, "absolute workspace path leaked into HISTORY.md");

  const restored = await restoreHistoryEntry({
    cwd: fixture.cwd,
    config: fixture.config,
    id: entry.id,
  });
  assert.equal(restored.entry.id, entry.id);
  assert.equal(await fs.readFile(oldPath, "utf8"), "# @summary: Builds a request payload.\nprint('v1')\n");
});

test("forced restore makes a verified safety archive of the file it replaces", async (t) => {
  const fixture = await makeFixture();
  t.after(() => fs.rm(fixture.root, { recursive: true, force: true }));

  const oldPath = path.join(fixture.cwd, "src", "service.v1.js");
  const replacementPath = path.join(fixture.cwd, "src", "service.v2.js");
  await fs.writeFile(oldPath, "export const value = 'archived-v1';\n");
  await fs.writeFile(replacementPath, "export const value = 'v2';\n");

  const archived = await archiveCandidates({
    cwd: fixture.cwd,
    config: fixture.config,
    replacementPath,
    candidates: [{ path: oldPath, reason: "test", oldVersion: 1, newVersion: 2 }],
  });
  const originalEntry = archived.archived[0];

  await fs.writeFile(oldPath, "export const value = 'current-conflict';\n");
  const restored = await restoreHistoryEntry({
    cwd: fixture.cwd,
    config: fixture.config,
    id: originalEntry.id,
    force: true,
  });

  assert.ok(restored.safetyEntry);
  assert.equal(await fs.readFile(oldPath, "utf8"), "export const value = 'archived-v1';\n");
  const safetyArchive = path.join(
    restored.historyRoot,
    ...restored.safetyEntry.archivePath.split("/"),
  );
  assert.equal(await fs.readFile(safetyArchive, "utf8"), "export const value = 'current-conflict';\n");
});

test("old files stay active when the replacement cannot be verified", async (t) => {
  const fixture = await makeFixture();
  t.after(() => fs.rm(fixture.root, { recursive: true, force: true }));

  const oldPath = path.join(fixture.cwd, "src", "missing.v1.ts");
  const replacementPath = path.join(fixture.cwd, "src", "missing.v2.ts");
  await fs.writeFile(oldPath, "export const old = true;\n");

  const result = await archiveCandidates({
    cwd: fixture.cwd,
    config: fixture.config,
    replacementPath,
    candidates: [{ path: oldPath, reason: "test", oldVersion: 1, newVersion: 2 }],
  });

  assert.equal(result.archived.length, 0);
  assert.equal(await fs.readFile(oldPath, "utf8"), "export const old = true;\n");
  assert.match(result.warnings.join(" "), /replacement could not be verified/);
});

test("oversized old files are preserved rather than partially archived", async (t) => {
  const fixture = await makeFixture();
  t.after(() => fs.rm(fixture.root, { recursive: true, force: true }));
  fixture.config.lifecycle.maxArchiveFileBytes = 10;

  const oldPath = path.join(fixture.cwd, "src", "large.v1.txt");
  const replacementPath = path.join(fixture.cwd, "src", "large.v2.txt");
  await fs.writeFile(oldPath, "this is larger than ten bytes\n");
  await fs.writeFile(replacementPath, "new\n");

  const result = await archiveCandidates({
    cwd: fixture.cwd,
    config: fixture.config,
    replacementPath,
    candidates: [{ path: oldPath, reason: "test", oldVersion: 1, newVersion: 2 }],
  });

  assert.equal(result.archived.length, 0);
  assert.equal(await fs.readFile(oldPath, "utf8"), "this is larger than ten bytes\n");
  assert.match(result.warnings.join(" "), /maxArchiveFileBytes/);
});

test("history listing reads verified entry metadata, not workspace source files", async (t) => {
  const fixture = await makeFixture();
  t.after(() => fs.rm(fixture.root, { recursive: true, force: true }));

  const oldPath = path.join(fixture.cwd, "src", "list.v1.md");
  const replacementPath = path.join(fixture.cwd, "src", "list.v2.md");
  await fs.writeFile(oldPath, "# Old document\n");
  await fs.writeFile(replacementPath, "# Current document\n");
  await archiveCandidates({
    cwd: fixture.cwd,
    config: fixture.config,
    replacementPath,
    candidates: [{ path: oldPath, reason: "test", oldVersion: 1, newVersion: 2 }],
  });

  const listed = await listHistoryEntries(fixture.cwd, fixture.config);
  assert.equal(listed.entries.length, 1);
  assert.equal(listed.entries[0].originalPath, "src/list.v1.md");
});

test("restore rejects malformed IDs before resolving a metadata path", async (t) => {
  const fixture = await makeFixture();
  t.after(() => fs.rm(fixture.root, { recursive: true, force: true }));

  await assert.rejects(
    restoreHistoryEntry({ cwd: fixture.cwd, config: fixture.config, id: "../../outside" }),
    /invalid workspace history archive ID/,
  );
});

test("tampered archive paths are ignored by listing and cannot drive pruning", async (t) => {
  const fixture = await makeFixture();
  t.after(() => fs.rm(fixture.root, { recursive: true, force: true }));

  const oldPath = path.join(fixture.cwd, "src", "tamper.v1.js");
  const replacementPath = path.join(fixture.cwd, "src", "tamper.v2.js");
  await fs.writeFile(oldPath, "export const old = true;\n");
  await fs.writeFile(replacementPath, "export const current = true;\n");
  const archived = await archiveCandidates({
    cwd: fixture.cwd,
    config: fixture.config,
    replacementPath,
    candidates: [{ path: oldPath, reason: "test", oldVersion: 1, newVersion: 2 }],
  });
  const entry = archived.archived[0];
  const metadataPath = path.join(archived.historyRoot, "entries", `${entry.id}.json`);
  const tampered = { ...entry, createdAt: "2000-01-01T00:00:00.000Z", archivePath: "../../outside.txt" };
  await fs.writeFile(metadataPath, `${JSON.stringify(tampered, null, 2)}\n`);
  const outside = path.join(fixture.root, "outside.txt");
  await fs.writeFile(outside, "must remain\n");

  const listed = await listHistoryEntries(fixture.cwd, fixture.config);
  assert.equal(listed.entries.length, 0);
  const pruned = await pruneHistory({
    cwd: fixture.cwd,
    config: fixture.config,
    olderThanDays: 1,
    apply: true,
  });
  assert.equal(pruned.pruned.length, 0);
  assert.equal(await fs.readFile(outside, "utf8"), "must remain\n");
});
