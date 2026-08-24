import path from "node:path";

const THRESHOLDS = Object.freeze({
  lines: 90,
  branches: 80,
  functions: 85,
});

function percentage(covered, total) {
  return total === 0 ? 100 : (covered / total) * 100;
}

export default async function* coverageGate(source) {
  for await (const event of source) {
    if (event.type !== "test:coverage") continue;
    const sourceRoot = `${path.resolve(event.data.summary.workingDirectory, "src")}${path.sep}`;
    const files = event.data.summary.files.filter((file) =>
      path.resolve(file.path).startsWith(sourceRoot),
    );
    const totals = files.reduce(
      (result, file) => ({
        lines: result.lines + file.totalLineCount,
        coveredLines: result.coveredLines + file.coveredLineCount,
        branches: result.branches + file.totalBranchCount,
        coveredBranches: result.coveredBranches + file.coveredBranchCount,
        functions: result.functions + file.totalFunctionCount,
        coveredFunctions: result.coveredFunctions + file.coveredFunctionCount,
      }),
      {
        lines: 0,
        coveredLines: 0,
        branches: 0,
        coveredBranches: 0,
        functions: 0,
        coveredFunctions: 0,
      },
    );
    const observed = {
      lines: percentage(totals.coveredLines, totals.lines),
      branches: percentage(totals.coveredBranches, totals.branches),
      functions: percentage(totals.coveredFunctions, totals.functions),
    };
    const failures = Object.entries(THRESHOLDS).filter(
      ([name, threshold]) => observed[name] < threshold,
    );

    yield `Source coverage: lines ${observed.lines.toFixed(2)}%, branches ${observed.branches.toFixed(2)}%, functions ${observed.functions.toFixed(2)}%\n`;
    if (files.length === 0) {
      process.exitCode = 1;
      yield "Coverage gate failed: no src files were measured.\n";
    } else if (failures.length > 0) {
      process.exitCode = 1;
      yield `Coverage gate failed: ${failures
        .map(([name, threshold]) => `${name} ${observed[name].toFixed(2)}% < ${threshold}%`)
        .join(", ")}\n`;
    } else {
      yield "Coverage gate passed.\n";
    }
  }
}
