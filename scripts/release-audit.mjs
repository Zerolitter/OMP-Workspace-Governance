import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const requiredRootFiles = new Set([
  ".gitattributes",
  ".gitignore",
  "CHANGELOG.md",
  "LICENSE",
  "PRIVACY.md",
  "PUBLIC_RELEASE_AUDIT.md",
  "README.md",
  "SECURITY.md",
  "package.json",
]);
const ignoredRepositoryDirectories = new Set([
  ".acceptance-workspace",
  ".git",
  "coverage",
  "node_modules",
  "omp-workspace-governance-public-v0.1.0",
]);
const allowedDirectories = new Map([
  [".github", new Set([".yml", ".yaml"])],
  ["src", new Set([".js"])],
  ["tests", new Set([".js"])],
  ["scripts", new Set([".mjs"])],
  ["examples", new Set([".json"])],
  ["skills", new Set([".md"])],
]);
const forbiddenBasenames = new Set([
  ".env",
  ".npmrc",
  ".pypirc",
  "credentials",
  "credentials.json",
  "id_ed25519",
  "id_rsa",
  "secrets.json",
]);
const forbiddenExtensions = new Set([
  ".7z",
  ".bak",
  ".db",
  ".gz",
  ".key",
  ".p12",
  ".pem",
  ".sqlite",
  ".sqlite3",
  ".tar",
  ".zip",
]);
const textPatterns = [
  { label: "Windows absolute path", regex: /(?:^|[\s"'`(])(?:[A-Za-z]:[\\/])[^\s"'`)]+/m },
  { label: "macOS user-home path", regex: /\/Users\/(?!example(?:\/|$)|user(?:\/|$)|name(?:\/|$))[^/\s]+\// },
  { label: "Linux user-home path", regex: /\/home\/(?!example(?:\/|$)|user(?:\/|$)|name(?:\/|$))[^/\s]+\// },
  { label: "private key material", regex: /-----BEGIN (?:RSA |OPENSSH |EC |DSA )?PRIVATE KEY-----/ },
  { label: "GitHub personal token", regex: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { label: "AWS access key", regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { label: "OpenAI-style secret", regex: /\bsk-[A-Za-z0-9_-]{32,}\b/ },
];

const errors = [];
const seenRootFiles = new Set();
let totalBytes = 0;

async function walk(directory, relative = "") {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const relativePath = relative ? path.posix.join(relative, entry.name) : entry.name;
    if (!relative && ignoredRepositoryDirectories.has(entry.name)) continue;
    const absolutePath = path.join(directory, entry.name);
    const stat = await fs.lstat(absolutePath);

    if (stat.isSymbolicLink()) {
      errors.push(`${relativePath}: symlinks are not allowed in the public source package`);
      continue;
    }

    if (stat.isDirectory()) {
      const top = relativePath.split("/")[0];
      if (!allowedDirectories.has(top)) {
        errors.push(`${relativePath}/: unexpected directory`);
        continue;
      }
      await walk(absolutePath, relativePath);
      continue;
    }

    if (!stat.isFile()) {
      errors.push(`${relativePath}: non-regular filesystem entry`);
      continue;
    }

    totalBytes += stat.size;
    if (stat.size > 1024 * 1024) errors.push(`${relativePath}: file exceeds 1 MiB`);

    const parts = relativePath.split("/");
    if (parts.length === 1) {
      if (!requiredRootFiles.has(relativePath)) errors.push(`${relativePath}: unexpected root file`);
      else seenRootFiles.add(relativePath);
    } else {
      const allowed = allowedDirectories.get(parts[0]);
      const extension = path.extname(entry.name).toLowerCase();
      if (!allowed?.has(extension)) errors.push(`${relativePath}: unexpected file type`);
    }

    const lowerName = entry.name.toLowerCase();
    if (forbiddenBasenames.has(lowerName)) errors.push(`${relativePath}: credential/environment filename`);
    if (forbiddenExtensions.has(path.extname(lowerName))) errors.push(`${relativePath}: archive/database/key file`);

    const content = await fs.readFile(absolutePath);
    if (content.includes(0)) {
      errors.push(`${relativePath}: binary/NUL content is not allowed`);
      continue;
    }
    const text = content.toString("utf8");
    for (const pattern of textPatterns) {
      if (pattern.regex.test(text)) errors.push(`${relativePath}: contains ${pattern.label}`);
    }
  }
}

await walk(root);

for (const required of requiredRootFiles) {
  if (!seenRootFiles.has(required)) errors.push(`${required}: required public file is missing`);
}
if (totalBytes > 5 * 1024 * 1024) errors.push(`release tree exceeds 5 MiB (${totalBytes} bytes)`);

try {
  const packageJson = JSON.parse(await fs.readFile(path.join(root, "package.json"), "utf8"));
  if (packageJson.name !== "omp-workspace-governance") errors.push("package.json: unexpected package name");
  if (!Array.isArray(packageJson.omp?.extensions) || packageJson.omp.extensions[0] !== "./src/index.js") {
    errors.push("package.json: omp.extensions must point to ./src/index.js");
  }
  if (!Array.isArray(packageJson.files) || !packageJson.files.includes("skills")) {
    errors.push("package.json: files must include bundled skills");
  }
} catch (error) {
  errors.push(`package.json: ${error instanceof Error ? error.message : String(error)}`);
}

try {
  const skillText = await fs.readFile(path.join(root, "skills", "workspace-governance", "SKILL.md"), "utf8");
  const frontmatter = skillText.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!frontmatter) {
    errors.push("skills/workspace-governance/SKILL.md: missing YAML frontmatter");
  } else {
    if (!/^name:\s*workspace-governance\s*$/m.test(frontmatter[1])) {
      errors.push("skills/workspace-governance/SKILL.md: unexpected skill name");
    }
    if (!/^description:\s*>?\s*$/m.test(frontmatter[1])) {
      errors.push("skills/workspace-governance/SKILL.md: description is required");
    }
  }
} catch {
  errors.push("skills/workspace-governance/SKILL.md: bundled skill is missing");
}

const ownHome = os.homedir();
if (ownHome && ownHome !== "/" && ownHome.length > 3) {
  const normalizedHome = ownHome.replaceAll("\\", "/");
  for (const relativePath of [...requiredRootFiles, "src/index.js", "src/core.js", "src/history.js"]) {
    try {
      const text = await fs.readFile(path.join(root, relativePath), "utf8");
      if (text.replaceAll("\\", "/").includes(normalizedHome)) {
        errors.push(`${relativePath}: embeds the release machine's home path`);
      }
    } catch {
      // Missing files are reported by the allowlist/required checks.
    }
  }
}

if (errors.length > 0) {
  console.error("Public release audit failed:\n");
  for (const error of errors) console.error(`- ${error}`);
  process.exitCode = 1;
} else {
  console.log(`Public release audit passed: ${totalBytes} bytes, no unexpected or obvious private files.`);
}
