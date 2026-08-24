import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import workspaceGovernance from "../src/index.js";
import {
  CASES_PER_TYPE,
  CLEAN_CASES_PER_TYPE,
  FILE_TYPES,
  TOTAL_ACCEPTANCE_CASES,
} from "./acceptance-matrix.js";
import { emit, makeContext, makePi, makeProject, simulateSuccessfulWrite } from "./test-helpers.js";

test("all 250 cross-format acceptance cases satisfy filename governance", async (t) => {
  const project = await makeProject();
  t.after(() => fs.rm(project.root, { recursive: true, force: true }));
  const pi = makePi();
  workspaceGovernance(pi);
  const ctx = makeContext(project.cwd);
  const failures = [];
  let passed = 0;
  let caseId = 0;

  for (const [typeName, suffix, makeContent] of FILE_TYPES) {
    for (let localId = 0; localId < CASES_PER_TYPE; localId += 1) {
      const clean = localId < CLEAN_CASES_PER_TYPE;
      const requestedName = clean
        ? `artifact-${localId}${suffix}`
        : `Artifact-Artifact-${localId}${suffix}`;
      const expectedName = `artifact-${localId}${suffix}`;
      const targetPath = path.posix.join("fixtures", typeName, requestedName);
      const content = makeContent(caseId);

      try {
        if (clean) {
          const result = await simulateSuccessfulWrite(pi, ctx, {
            toolCallId: `acceptance-${caseId}`,
            targetPath,
            content,
          });
          if (result.before?.block) throw new Error(result.before.reason);
          const observed = await fs.readFile(path.join(project.cwd, targetPath), "utf8");
          if (observed !== content) throw new Error("written content did not round-trip");
        } else {
          const result = await emit(
            pi,
            "tool_call",
            {
              type: "tool_call",
              toolCallId: `acceptance-${caseId}`,
              toolName: "write",
              input: { path: targetPath, content },
            },
            ctx,
          );
          if (result?.block !== true) throw new Error("duplicate-token filename was not blocked");
          const expectedSuggestion = `Suggested: fixtures/${typeName}/${expectedName}`;
          if (!result.reason.includes(expectedSuggestion)) {
            throw new Error(`missing suggestion: ${expectedSuggestion}`);
          }
        }
        passed += 1;
      } catch (error) {
        failures.push({
          caseId,
          typeName,
          requestedName,
          error: error instanceof Error ? error.message : String(error),
        });
      }
      caseId += 1;
    }
  }

  assert.equal(caseId, TOTAL_ACCEPTANCE_CASES);
  assert.deepEqual(failures, []);
  assert.equal(passed, TOTAL_ACCEPTANCE_CASES);
});
