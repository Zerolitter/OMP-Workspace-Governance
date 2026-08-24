export const CASES_PER_TYPE = 10;
export const CLEAN_CASES_PER_TYPE = 5;

export const FILE_TYPES = Object.freeze([
  ["javascript", ".js", (id) => `export const acceptanceCase = ${id};\n`],
  ["javascript-module", ".mjs", (id) => `export const acceptanceCase = ${id};\n`],
  ["commonjs", ".cjs", (id) => `exports.acceptanceCase = ${id};\n`],
  ["typescript", ".ts", (id) => `export const acceptanceCase: number = ${id};\n`],
  ["typescript-react", ".tsx", (id) => `export const AcceptanceCase = () => <span>${id}</span>;\n`],
  ["javascript-react", ".jsx", (id) => `export const AcceptanceCase = () => <span>${id}</span>;\n`],
  ["python", ".py", (id) => `ACCEPTANCE_CASE = ${id}\n`],
  ["ruby", ".rb", (id) => `ACCEPTANCE_CASE = ${id}\n`],
  ["go", ".go", (id) => `package fixture\n\nconst AcceptanceCase = ${id}\n`],
  ["rust", ".rs", (id) => `pub const ACCEPTANCE_CASE: usize = ${id};\n`],
  ["java", ".java", (id) => `final class AcceptanceCase${id} {}\n`],
  ["kotlin", ".kt", (id) => `const val ACCEPTANCE_CASE = ${id}\n`],
  ["csharp", ".cs", (id) => `internal static class AcceptanceCase${id} {}\n`],
  ["cpp", ".cpp", (id) => `constexpr int acceptance_case = ${id};\n`],
  ["c", ".c", (id) => `const int acceptance_case = ${id};\n`],
  ["header", ".h", (id) => `#define ACCEPTANCE_CASE ${id}\n`],
  ["php", ".php", (id) => `<?php const ACCEPTANCE_CASE = ${id};\n`],
  ["swift", ".swift", (id) => `let acceptanceCase = ${id}\n`],
  ["shell", ".sh", (id) => `ACCEPTANCE_CASE=${id}\n`],
  ["powershell", ".ps1", (id) => `$AcceptanceCase = ${id}\n`],
  ["json", ".json", (id) => `${JSON.stringify({ acceptanceCase: id })}\n`],
  ["yaml", ".yaml", (id) => `acceptanceCase: ${id}\n`],
  ["toml", ".toml", (id) => `acceptance_case = ${id}\n`],
  ["markdown", ".md", (id) => `# Acceptance case ${id}\n`],
  ["sql", ".sql", (id) => `SELECT ${id} AS acceptance_case;\n`],
]);

export const TOTAL_ACCEPTANCE_CASES = FILE_TYPES.length * CASES_PER_TYPE;
