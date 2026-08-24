import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";

export const CONFIG_RELATIVE_PATH = ".omp/workspace-governance.json";

export const DEFAULT_CONFIG = Object.freeze({
  schemaVersion: 1,
  enabled: false,
  naming: {
    mode: "block",
    parentDepth: 4,
    maxFilenameLength: 120,
    exemptNames: [
      "AGENTS.md",
      "CHANGELOG.md",
      "CONTRIBUTING.md",
      "Dockerfile",
      "LICENSE",
      "LICENSE.md",
      "Makefile",
      "README.md",
      "SECURITY.md",
      "__init__.py",
      "biome.json",
      "bun.lock",
      "bun.lockb",
      "deno.json",
      "eslint.config.js",
      "eslint.config.mjs",
      "go.mod",
      "go.sum",
      "index.js",
      "index.jsx",
      "index.ts",
      "index.tsx",
      "jsconfig.json",
      "package-lock.json",
      "package.json",
      "pnpm-lock.yaml",
      "pyproject.toml",
      "requirements.txt",
      "tsconfig.json",
      "yarn.lock",
    ],
    structuralDirectoryTokens: [
      "app",
      "apps",
      "bin",
      "build",
      "config",
      "configs",
      "dist",
      "doc",
      "docs",
      "example",
      "examples",
      "include",
      "lib",
      "libs",
      "package",
      "packages",
      "script",
      "scripts",
      "spec",
      "specs",
      "src",
      "test",
      "tests",
      "tool",
      "tools",
    ],
    allowRepeatedTokens: [
      "and",
      "by",
      "for",
      "from",
      "in",
      "of",
      "on",
      "or",
      "the",
      "to",
      "with",
    ],
  },
  lifecycle: {
    enabled: true,
    autoArchiveVersionedSiblings: false,
    versionedSiblingMode: "nearest-older",
    archiveLocation: "external",
    workspaceArchiveDirectory: ".workspace-history",
    historyFile: "HISTORY.md",
    manifestFile: "manifest.jsonl",
    maxArchiveFileBytes: 8 * 1024 * 1024,
    maxCandidatesPerWrite: 5,
    maxSummaryLength: 180,
    planTtlMinutes: 15,
  },
  exclude: [
    ".git",
    ".git/**",
    ".hg",
    ".hg/**",
    ".idea",
    ".idea/**",
    ".next",
    ".next/**",
    ".omp",
    ".omp/**",
    ".svn",
    ".svn/**",
    ".venv",
    ".venv/**",
    ".vscode",
    ".vscode/**",
    ".workspace-history",
    ".workspace-history/**",
    "**/.cache/**",
    "**/.git/**",
    "**/.next/**",
    "**/.venv/**",
    "**/build/**",
    "**/coverage/**",
    "**/dist/**",
    "**/node_modules/**",
    "**/target/**",
    "**/vendor/**",
    "**/venv/**",
    "build",
    "build/**",
    "coverage",
    "coverage/**",
    "dist",
    "dist/**",
    "node_modules",
    "node_modules/**",
    "target",
    "target/**",
    "vendor",
    "vendor/**",
    "venv",
    "venv/**",
  ],
});

export const ENABLED_PROJECT_CONFIG = Object.freeze({
  schemaVersion: 1,
  enabled: true,
  naming: {
    mode: "block",
    parentDepth: 4,
    maxFilenameLength: 120,
  },
  lifecycle: {
    enabled: true,
    autoArchiveVersionedSiblings: false,
    versionedSiblingMode: "nearest-older",
    archiveLocation: "external",
    workspaceArchiveDirectory: ".workspace-history",
    maxArchiveFileBytes: 8388608,
    maxCandidatesPerWrite: 5,
    maxSummaryLength: 180,
    planTtlMinutes: 15,
  },
  exclude: [...DEFAULT_CONFIG.exclude],
});

export const AUTOMATIC_PROJECT_CONFIG = Object.freeze({
  ...ENABLED_PROJECT_CONFIG,
  lifecycle: {
    ...ENABLED_PROJECT_CONFIG.lifecycle,
    autoArchiveVersionedSiblings: true,
    versionedSiblingMode: "all-older",
  },
});

const COMPOUND_SUFFIX_MARKERS = new Set([
  "config",
  "d",
  "schema",
  "spec",
  "test",
]);

const URI_SCHEME_RE = /^[a-z][a-z0-9+.-]*:\/\//i;
const HASHLINE_PATH_RE = /^\[([^#\]\r\n]+)#[^\]\r\n]*\]$/;

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function boundedInteger(value, fallback, min, max) {
  if (!Number.isInteger(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function boundedNumber(value, fallback, min, max) {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function stringArray(value, fallback) {
  if (!Array.isArray(value)) return [...fallback];
  return value.filter((item) => typeof item === "string" && item.trim().length > 0);
}

function configuredBasename(value, fallback, label) {
  if (typeof value !== "string" || !value.trim()) return fallback;
  const trimmed = value.trim();
  if (
    trimmed.includes("\0") ||
    trimmed === "." ||
    trimmed === ".." ||
    path.basename(trimmed) !== trimmed
  ) {
    throw new Error(`${label} must be a plain filename`);
  }
  return trimmed;
}

/**
 * Normalize a public project configuration while ignoring unknown fields.
 * Unknown fields are deliberately tolerated so newer configs fail soft on older releases.
 */
export function normalizeConfig(raw) {
  const config = clone(DEFAULT_CONFIG);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return config;

  if (raw.schemaVersion !== undefined && raw.schemaVersion !== 1) {
    throw new Error(`Unsupported workspace-governance schemaVersion: ${String(raw.schemaVersion)}`);
  }

  if (typeof raw.enabled === "boolean") config.enabled = raw.enabled;

  if (raw.naming && typeof raw.naming === "object" && !Array.isArray(raw.naming)) {
    const naming = raw.naming;
    if (["block", "warn", "off"].includes(naming.mode)) config.naming.mode = naming.mode;
    config.naming.parentDepth = boundedInteger(
      naming.parentDepth,
      config.naming.parentDepth,
      1,
      12,
    );
    config.naming.maxFilenameLength = boundedInteger(
      naming.maxFilenameLength,
      config.naming.maxFilenameLength,
      32,
      255,
    );
    config.naming.exemptNames = stringArray(naming.exemptNames, config.naming.exemptNames);
    config.naming.structuralDirectoryTokens = stringArray(
      naming.structuralDirectoryTokens,
      config.naming.structuralDirectoryTokens,
    );
    config.naming.allowRepeatedTokens = stringArray(
      naming.allowRepeatedTokens,
      config.naming.allowRepeatedTokens,
    );
  }

  if (raw.lifecycle && typeof raw.lifecycle === "object" && !Array.isArray(raw.lifecycle)) {
    const lifecycle = raw.lifecycle;
    if (typeof lifecycle.enabled === "boolean") config.lifecycle.enabled = lifecycle.enabled;
    if (typeof lifecycle.autoArchiveVersionedSiblings === "boolean") {
      config.lifecycle.autoArchiveVersionedSiblings = lifecycle.autoArchiveVersionedSiblings;
    }
    if (["nearest-older", "all-older"].includes(lifecycle.versionedSiblingMode)) {
      config.lifecycle.versionedSiblingMode = lifecycle.versionedSiblingMode;
    }
    if (["external", "workspace"].includes(lifecycle.archiveLocation)) {
      config.lifecycle.archiveLocation = lifecycle.archiveLocation;
    }
    if (
      typeof lifecycle.workspaceArchiveDirectory === "string" &&
      lifecycle.workspaceArchiveDirectory.trim().length > 0
    ) {
      config.lifecycle.workspaceArchiveDirectory = lifecycle.workspaceArchiveDirectory.trim();
    }
    if (typeof lifecycle.externalArchiveRoot === "string" && lifecycle.externalArchiveRoot.trim()) {
      config.lifecycle.externalArchiveRoot = lifecycle.externalArchiveRoot.trim();
    }
    config.lifecycle.historyFile = configuredBasename(
      lifecycle.historyFile,
      config.lifecycle.historyFile,
      "lifecycle.historyFile",
    );
    config.lifecycle.manifestFile = configuredBasename(
      lifecycle.manifestFile,
      config.lifecycle.manifestFile,
      "lifecycle.manifestFile",
    );
    config.lifecycle.maxArchiveFileBytes = boundedNumber(
      lifecycle.maxArchiveFileBytes,
      config.lifecycle.maxArchiveFileBytes,
      1024,
      1024 * 1024 * 1024,
    );
    config.lifecycle.maxCandidatesPerWrite = boundedInteger(
      lifecycle.maxCandidatesPerWrite,
      config.lifecycle.maxCandidatesPerWrite,
      1,
      100,
    );
    config.lifecycle.maxSummaryLength = boundedInteger(
      lifecycle.maxSummaryLength,
      config.lifecycle.maxSummaryLength,
      40,
      500,
    );
    config.lifecycle.planTtlMinutes = boundedInteger(
      lifecycle.planTtlMinutes,
      config.lifecycle.planTtlMinutes,
      1,
      1440,
    );
  }

  config.exclude = stringArray(raw.exclude, config.exclude);
  if (config.lifecycle.historyFile.toLocaleLowerCase() === config.lifecycle.manifestFile.toLocaleLowerCase()) {
    throw new Error("lifecycle.historyFile and lifecycle.manifestFile must be different files");
  }
  return config;
}

export function normalizeSlashes(value) {
  return value.replaceAll("\\", "/");
}

export function normalizeRelativePath(cwd, absolutePath) {
  return normalizeSlashes(path.relative(cwd, absolutePath));
}

export function isInside(root, candidate) {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return (
    relative === "" ||
    (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
  );
}

/**
 * Verify containment using the real filesystem, not only lexical path segments.
 * For a new target, the closest existing ancestor is checked so a symlinked
 * directory cannot redirect a later write outside the workspace.
 */
export async function isFilesystemPathInside(root, candidate, { allowMissingLeaf = false } = {}) {
  const resolvedRoot = path.resolve(root);
  const resolvedCandidate = path.resolve(candidate);
  if (!isInside(resolvedRoot, resolvedCandidate)) return false;

  let rootReal;
  try {
    rootReal = await fs.realpath(resolvedRoot);
  } catch {
    return false;
  }

  let probe = resolvedCandidate;
  while (true) {
    try {
      const probeReal = await fs.realpath(probe);
      return isInside(rootReal, probeReal);
    } catch (error) {
      if (!allowMissingLeaf || !error || typeof error !== "object" || error.code !== "ENOENT") {
        return false;
      }
      const parent = path.dirname(probe);
      if (parent === probe || !isInside(resolvedRoot, parent)) return false;
      probe = parent;
    }
  }
}

export function unwrapWritePath(rawPath) {
  if (typeof rawPath !== "string") return null;
  let value = rawPath.trim();
  if (!value || value.includes("\0")) return null;

  const hashline = value.match(HASHLINE_PATH_RE);
  if (hashline) value = hashline[1].trim();

  // OMP's write tool also addresses virtual devices, archive members, and database rows.
  // Workspace governance intentionally ignores those non-filesystem targets.
  if (URI_SCHEME_RE.test(value) && !path.win32.isAbsolute(value)) return null;
  if (value.includes("::")) return null;
  return value;
}

/**
 * Resolve only ordinary files inside the active workspace. Absolute paths outside cwd are ignored.
 */
export function resolveLocalTarget(cwd, rawPath) {
  const unwrapped = unwrapWritePath(rawPath);
  if (!unwrapped) return null;
  const target = path.resolve(cwd, unwrapped);
  if (!isInside(cwd, target)) return null;
  return target;
}

function escapeRegExp(value) {
  return value.replace(/[|\\{}()[\]^$+?.]/g, "\\$&");
}

/** Convert a small, dependency-free glob subset to RegExp. */
export function globToRegExp(glob, caseInsensitive = process.platform === "win32") {
  const normalized = normalizeSlashes(glob.trim()).replace(/^\.\//, "");
  let source = "^";

  for (let index = 0; index < normalized.length; index += 1) {
    const char = normalized[index];
    if (char === "*") {
      const isDouble = normalized[index + 1] === "*";
      if (isDouble) {
        index += 1;
        if (normalized[index + 1] === "/") {
          index += 1;
          source += "(?:.*/)?";
        } else {
          source += ".*";
        }
      } else {
        source += "[^/]*";
      }
      continue;
    }
    if (char === "?") {
      source += "[^/]";
      continue;
    }
    source += escapeRegExp(char);
  }

  source += "$";
  return new RegExp(source, caseInsensitive ? "i" : "");
}

export function matchesGlob(relativePath, glob) {
  const normalized = normalizeSlashes(relativePath).replace(/^\.\//, "");
  return globToRegExp(glob).test(normalized);
}

export function isExcluded(relativePath, config) {
  const normalized = normalizeSlashes(relativePath).replace(/^\.\//, "");
  return config.exclude.some((pattern) => matchesGlob(normalized, pattern));
}

export function tokenize(value) {
  return (value.match(/[\p{L}\p{N}]+/gu) ?? []).map((token) => token.toLocaleLowerCase());
}

/**
 * Split a name while retaining meaningful compound suffixes and a version marker.
 * Supported versions: .v2, -v2, and _v2 immediately before the suffix.
 */
export function splitFileName(fileName) {
  const lastDot = fileName.lastIndexOf(".");
  let base = fileName;
  let suffix = "";

  if (lastDot > 0) {
    suffix = fileName.slice(lastDot);
    base = fileName.slice(0, lastDot);

    const previousDot = base.lastIndexOf(".");
    if (previousDot > 0) {
      const marker = base.slice(previousDot + 1).toLocaleLowerCase();
      if (COMPOUND_SUFFIX_MARKERS.has(marker)) {
        suffix = base.slice(previousDot) + suffix;
        base = base.slice(0, previousDot);
      }
    }
  }

  const versionMatch = base.match(/^(.*?)([._-]v(\d+))$/i);
  if (!versionMatch) {
    return {
      root: base,
      suffix,
      versionToken: "",
      version: null,
    };
  }

  return {
    root: versionMatch[1],
    suffix,
    versionToken: versionMatch[2],
    version: Number.parseInt(versionMatch[3], 10),
  };
}

export function fileFamilyKey(fileName) {
  const parts = splitFileName(fileName);
  return `${parts.root.toLocaleLowerCase()}\u0000${parts.suffix.toLocaleLowerCase()}`;
}

function parentNamespaceTokens(cwd, targetPath, config) {
  const relativeParent = path.relative(cwd, path.dirname(targetPath));
  if (!relativeParent || relativeParent === ".") return [];

  const structural = new Set(
    config.naming.structuralDirectoryTokens.map((token) => token.toLocaleLowerCase()),
  );

  return relativeParent
    .split(path.sep)
    .filter(Boolean)
    .slice(-config.naming.parentDepth)
    .flatMap((segment) => tokenize(segment))
    .filter((token) => !structural.has(token));
}

function longestNamespacePrefix(fileTokens, namespaceTokens) {
  const maximum = Math.min(fileTokens.length - 1, namespaceTokens.length);
  for (let size = maximum; size >= 1; size -= 1) {
    const filePrefix = fileTokens.slice(0, size);
    const namespaceSuffix = namespaceTokens.slice(-size);
    if (filePrefix.every((token, index) => token === namespaceSuffix[index])) return size;
  }
  return 0;
}

export function suggestFilename(cwd, targetPath, config) {
  const fileName = path.basename(targetPath);
  if (!fileName || fileName.startsWith(".")) return null;

  const exempt = new Set(config.naming.exemptNames.map((name) => name.toLocaleLowerCase()));
  if (exempt.has(fileName.toLocaleLowerCase())) return null;

  const parts = splitFileName(fileName);
  let tokens = tokenize(parts.root);
  if (tokens.length === 0) return null;

  const originalTokens = [...tokens];
  const reasons = [];
  const namespaceTokens = parentNamespaceTokens(cwd, targetPath, config);
  const prefixLength = longestNamespacePrefix(tokens, namespaceTokens);

  if (prefixLength > 0) {
    const removed = tokens.slice(0, prefixLength);
    tokens = tokens.slice(prefixLength);
    reasons.push(`repeats parent namespace: ${removed.join("-")}`);
  }

  while (tokens.length > 1 && namespaceTokens.includes(tokens[0])) {
    reasons.push(`repeats parent token: ${tokens[0]}`);
    tokens.shift();
  }

  const allowedRepeats = new Set(
    config.naming.allowRepeatedTokens.map((token) => token.toLocaleLowerCase()),
  );
  const seen = new Set();
  const duplicateTokens = [];
  tokens = tokens.filter((token) => {
    if (allowedRepeats.has(token)) return true;
    if (seen.has(token)) {
      duplicateTokens.push(token);
      return false;
    }
    seen.add(token);
    return true;
  });

  if (duplicateTokens.length > 0) {
    reasons.push(`repeats token: ${[...new Set(duplicateTokens)].join(", ")}`);
  }

  if (tokens.length === 0) tokens = originalTokens.slice(-1);

  const normalizedVersion = parts.versionToken.toLocaleLowerCase();
  const normalizedSuffix = parts.suffix.toLocaleLowerCase();
  let suggestedRoot = tokens.join("-");
  let suggestedName = `${suggestedRoot}${normalizedVersion}${normalizedSuffix}`;

  if (fileName !== fileName.toLocaleLowerCase() || parts.root !== originalTokens.join("-")) {
    if (suggestedName !== fileName && !reasons.some((reason) => reason.startsWith("repeats"))) {
      reasons.push("use lowercase kebab-case");
    }
  }

  if (fileName.length > config.naming.maxFilenameLength) {
    reasons.push(`filename exceeds ${config.naming.maxFilenameLength} characters`);
    const rootLimit = Math.max(
      1,
      config.naming.maxFilenameLength - normalizedVersion.length - normalizedSuffix.length,
    );
    suggestedRoot = suggestedRoot.slice(0, rootLimit).replace(/[-._]+$/u, "") || suggestedRoot[0];
    suggestedName = `${suggestedRoot}${normalizedVersion}${normalizedSuffix}`;
  }

  if (suggestedName === fileName) return null;

  return {
    requestedName: fileName,
    suggestedName,
    suggestedPath: path.join(path.dirname(targetPath), suggestedName),
    reasons: reasons.length > 0 ? reasons : ["normalize filename"],
  };
}

export function compactTimestamp(date = new Date()) {
  return date.toISOString().replace(/[-:.]/g, "").replace("Z", "Z");
}

export function sanitizeSummary(value, maxLength = 180) {
  const cleaned = String(value ?? "")
    .replace(/\s+/g, " ")
    .replaceAll("`", "'")
    .trim();
  if (cleaned.length <= maxLength) return cleaned;
  return `${cleaned.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`;
}

export function projectId(cwd) {
  const normalized = normalizeSlashes(path.resolve(cwd));
  const identity = process.platform === "win32" ? normalized.toLocaleLowerCase() : normalized;
  return createHash("sha256").update(identity).digest("hex").slice(0, 20);
}

export function expandHome(value) {
  if (value === "~") return os.homedir();
  if (value.startsWith(`~${path.sep}`) || value.startsWith("~/") || value.startsWith("~\\")) {
    return path.join(os.homedir(), value.slice(2));
  }
  return value;
}

export function resolveHistoryRoot(cwd, config) {
  const id = projectId(cwd);
  if (config.lifecycle.archiveLocation === "workspace") {
    const root = path.resolve(cwd, config.lifecycle.workspaceArchiveDirectory);
    if (!isInside(cwd, root) || root === path.resolve(cwd)) {
      throw new Error("workspaceArchiveDirectory must resolve to a child directory of the workspace");
    }
    return root;
  }

  const configured = config.lifecycle.externalArchiveRoot;
  let base;
  if (configured) {
    const expanded = expandHome(configured);
    if (!path.isAbsolute(expanded)) {
      throw new Error("lifecycle.externalArchiveRoot must be an absolute path or start with ~/");
    }
    base = path.resolve(expanded);
  } else {
    base = path.join(os.homedir(), ".omp", "workspace-governance");
  }
  return path.join(base, "projects", id);
}

export function replacementPlanKey(cwd, targetPath) {
  return `${projectId(cwd)}:${normalizeRelativePath(cwd, targetPath)}`;
}

export function createEntryId({ createdAt, originalPath, replacementPath, originalSha256 }) {
  const digest = createHash("sha256")
    .update(`${createdAt}\n${originalPath}\n${replacementPath}\n${originalSha256}`)
    .digest("hex")
    .slice(0, 12);
  return `${compactTimestamp(new Date(createdAt))}-${digest}`;
}
