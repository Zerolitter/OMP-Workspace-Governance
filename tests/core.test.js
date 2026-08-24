import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  AUTOMATIC_PROJECT_CONFIG,
  DEFAULT_CONFIG,
  isFilesystemPathInside,
  isExcluded,
  normalizeConfig,
  resolveHistoryRoot,
  resolveLocalTarget,
  splitFileName,
  suggestFilename,
} from "../src/core.js";

test("public defaults are inert until a project opts in", () => {
  const config = normalizeConfig(null);
  assert.equal(config.enabled, false);
  assert.equal(config.lifecycle.autoArchiveVersionedSiblings, false);
  assert.equal(config.lifecycle.archiveLocation, "external");
});

test("duplicate semantic tokens are removed without project-specific knowledge", () => {
  const cwd = path.resolve("/tmp/example-workspace");
  const config = normalizeConfig(AUTOMATIC_PROJECT_CONFIG);
  const target = path.join(cwd, "Local-service-model-agent-agent-request.v1.py");
  const result = suggestFilename(cwd, target, config);

  assert.ok(result);
  assert.equal(result.suggestedName, "local-service-model-agent-request.v1.py");
  assert.match(result.reasons.join(" "), /repeats token: agent/);
});

test("parent directories provide namespace and are removed from a new filename", () => {
  const cwd = path.resolve("/tmp/example-workspace");
  const config = normalizeConfig(AUTOMATIC_PROJECT_CONFIG);
  const target = path.join(
    cwd,
    "local-service",
    "model",
    "local-service-model-agent-request.v1.py",
  );
  const result = suggestFilename(cwd, target, config);

  assert.ok(result);
  assert.equal(result.suggestedName, "agent-request.v1.py");
  assert.match(result.reasons.join(" "), /parent namespace/);
});

test("clean conventional and clean local names are not rewritten", () => {
  const cwd = path.resolve("/tmp/example-workspace");
  const config = normalizeConfig(AUTOMATIC_PROJECT_CONFIG);

  assert.equal(suggestFilename(cwd, path.join(cwd, "README.md"), config), null);
  assert.equal(
    suggestFilename(cwd, path.join(cwd, "model", "selection-request.v1.py"), config),
    null,
  );
});

test("compound suffix and version parsing is stable", () => {
  assert.deepEqual(splitFileName("widget.v12.schema.json"), {
    root: "widget",
    suffix: ".schema.json",
    versionToken: ".v12",
    version: 12,
  });
  assert.deepEqual(splitFileName("widget-v2.test.ts"), {
    root: "widget",
    suffix: ".test.ts",
    versionToken: "-v2",
    version: 2,
  });
});

test("generic generated and extension paths are excluded", () => {
  const config = normalizeConfig(DEFAULT_CONFIG);
  assert.equal(isExcluded("node_modules/lib/index.js", config), true);
  assert.equal(isExcluded("packages/api/dist/index.js", config), true);
  assert.equal(isExcluded(".omp/workspace-governance.json", config), true);
  assert.equal(isExcluded("src/index.js", config), false);
});

test("only ordinary targets inside the workspace are governed", () => {
  const cwd = path.resolve("/tmp/example-workspace");
  assert.equal(resolveLocalTarget(cwd, "src/index.js"), path.join(cwd, "src/index.js"));
  assert.equal(resolveLocalTarget(cwd, "../outside.txt"), null);
  assert.equal(resolveLocalTarget(cwd, "xd://device"), null);
  assert.equal(resolveLocalTarget(cwd, "archive.zip::member.txt"), null);
});

test("maximum filename length is enforced even when casing and separators are already clean", () => {
  const cwd = path.resolve("/tmp/example-workspace");
  const config = normalizeConfig({
    ...AUTOMATIC_PROJECT_CONFIG,
    naming: { ...AUTOMATIC_PROJECT_CONFIG.naming, maxFilenameLength: 32 },
  });
  const result = suggestFilename(cwd, path.join(cwd, `${"a".repeat(40)}.js`), config);

  assert.ok(result);
  assert.ok(result.suggestedName.length <= 32);
  assert.match(result.reasons.join(" "), /exceeds 32 characters/);
});

test("unsafe history filenames and relative external roots are rejected", () => {
  assert.throws(
    () => normalizeConfig({ lifecycle: { historyFile: "../HISTORY.md" } }),
    /plain filename/,
  );
  assert.throws(
    () => normalizeConfig({ lifecycle: { historyFile: "ledger.txt", manifestFile: "LEDGER.TXT" } }),
    /must be different/,
  );

  const config = normalizeConfig({ lifecycle: { externalArchiveRoot: "relative-history" } });
  assert.throws(() => resolveHistoryRoot(path.resolve("/tmp/example-workspace"), config), /absolute path/);
});

test("real filesystem containment detects a symlinked directory escape", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "wg-containment-test-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const workspace = path.join(root, "workspace");
  const outside = path.join(root, "outside");
  await fs.mkdir(workspace);
  await fs.mkdir(outside);
  try {
    await fs.symlink(outside, path.join(workspace, "linked"), process.platform === "win32" ? "junction" : "dir");
  } catch (error) {
    if (error && typeof error === "object" && ["EPERM", "EACCES"].includes(error.code)) {
      t.skip("symlink creation is not available in this environment");
      return;
    }
    throw error;
  }

  assert.equal(
    await isFilesystemPathInside(workspace, path.join(workspace, "linked", "new.js"), {
      allowMissingLeaf: true,
    }),
    false,
  );
});
