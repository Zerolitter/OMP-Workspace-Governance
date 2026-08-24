import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import * as fs from "node:fs/promises";
import * as path from "node:path";

import {
  createEntryId,
  isExcluded,
  isFilesystemPathInside,
  isInside,
  normalizeRelativePath,
  normalizeSlashes,
  projectId,
  resolveHistoryRoot,
  sanitizeSummary,
} from "./core.js";

const HISTORY_HEADER = (id) => [
  "# Workspace History",
  "",
  `Project ID: \`${id}\``,
  "",
  "This ledger contains relative paths, hashes, and short deterministic summaries.",
  "No absolute workspace path or file content is written to this ledger.",
  "",
].join("\n");

const ENTRY_ID_RE = /^\d{8}T\d{9}Z-[a-f0-9]{12}$/;
const SHA256_RE = /^[a-f0-9]{64}$/;

function assertEntryId(id) {
  if (typeof id !== "string" || !ENTRY_ID_RE.test(id)) {
    throw new Error("invalid workspace history archive ID");
  }
  return id;
}

function assertRelativeRecordPath(value, label) {
  if (typeof value !== "string" || !value.trim() || value.includes("\0")) {
    throw new Error(`history entry has an invalid ${label}`);
  }
  const normalized = normalizeSlashes(value);
  if (
    path.posix.isAbsolute(normalized) ||
    normalized === "." ||
    normalized === ".." ||
    normalized.startsWith("../") ||
    path.posix.normalize(normalized) !== normalized
  ) {
    throw new Error(`history entry ${label} is not a safe relative path`);
  }
  return normalized;
}

function validateHistoryEntry(entry, { expectedId, expectedProjectId } = {}) {
  if (!entry || typeof entry !== "object" || Array.isArray(entry) || entry.schemaVersion !== 1) {
    throw new Error("history entry has an unsupported schema");
  }
  const id = assertEntryId(entry.id);
  if (expectedId && id !== expectedId) throw new Error("history entry ID does not match its metadata file");
  if (expectedProjectId && entry.projectId !== expectedProjectId) {
    throw new Error("history entry belongs to a different workspace");
  }
  assertRelativeRecordPath(entry.originalPath, "originalPath");
  assertRelativeRecordPath(entry.replacementPath, "replacementPath");
  const archivePath = assertRelativeRecordPath(entry.archivePath, "archivePath");
  if (!archivePath.startsWith("files/") || !archivePath.endsWith(".archived")) {
    throw new Error("history entry archivePath is outside the managed files directory");
  }
  if (typeof entry.originalSha256 !== "string" || !SHA256_RE.test(entry.originalSha256)) {
    throw new Error("history entry has an invalid original SHA-256");
  }
  return entry;
}

function resolveStoredPath(root, relativePath, label) {
  const safeRelative = assertRelativeRecordPath(relativePath, label);
  const resolved = path.resolve(root, ...safeRelative.split("/"));
  if (!isInside(root, resolved)) throw new Error(`history entry ${label} escapes the history root`);
  return resolved;
}

async function pathExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

export async function hashFile(filePath) {
  const hash = createHash("sha256");
  await new Promise((resolve, reject) => {
    const stream = createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", resolve);
  });
  return hash.digest("hex");
}

async function readHead(filePath, maximumBytes = 64 * 1024) {
  const handle = await fs.open(filePath, "r");
  try {
    const buffer = Buffer.alloc(maximumBytes);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    return buffer.subarray(0, bytesRead).toString("utf8");
  } finally {
    await handle.close();
  }
}

export async function summarizeFile(filePath, explicitSummary, maximumLength = 180) {
  if (typeof explicitSummary === "string" && explicitSummary.trim()) {
    return sanitizeSummary(explicitSummary, maximumLength);
  }

  let text;
  try {
    text = await readHead(filePath);
  } catch {
    return sanitizeSummary(`Previous version of ${path.basename(filePath)}`, maximumLength);
  }

  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 100);

  for (const line of lines) {
    const match = line.match(/@summary:\s*(.+)$/i);
    if (match) return sanitizeSummary(match[1], maximumLength);
  }

  for (const line of lines) {
    const match = line.match(/^#{1,6}\s+(.+)$/);
    if (match) return sanitizeSummary(match[1], maximumLength);
  }

  for (const line of lines.slice(0, 25)) {
    const match = line.match(/^(?:\/\/|#|\/\*+|\*)\s*(.+?)(?:\*\/)?$/);
    if (match && match[1].trim().length >= 12) {
      return sanitizeSummary(match[1], maximumLength);
    }
  }

  for (const line of lines.slice(0, 50)) {
    if (/^(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:class|interface|type|function|def)\s+/i.test(line)) {
      return sanitizeSummary(line, maximumLength);
    }
  }

  return sanitizeSummary(`Previous version of ${path.basename(filePath)}`, maximumLength);
}

async function writeAtomic(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.tmp-${process.pid}-${Date.now().toString(36)}`;
  await fs.writeFile(temporary, content);
  try {
    await fs.rename(temporary, filePath);
  } catch (error) {
    await fs.rm(temporary, { force: true }).catch(() => undefined);
    throw error;
  }
}

async function ensureHistoryLayout(cwd, historyRoot, config) {
  const id = projectId(cwd);
  const entriesDirectory = path.join(historyRoot, "entries");
  const filesDirectory = path.join(historyRoot, "files");
  const historyFile = path.join(historyRoot, config.lifecycle.historyFile);
  const manifestFile = path.join(historyRoot, config.lifecycle.manifestFile);

  if (
    isInside(cwd, historyRoot) &&
    !(await isFilesystemPathInside(cwd, historyRoot, { allowMissingLeaf: true }))
  ) {
    throw new Error("workspace history path escapes the workspace through a symlink");
  }

  await fs.mkdir(entriesDirectory, { recursive: true });
  await fs.mkdir(filesDirectory, { recursive: true });
  for (const directory of [historyRoot, entriesDirectory, filesDirectory]) {
    const stat = await fs.lstat(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      throw new Error(`history layout contains a symlink or non-directory: ${path.basename(directory)}`);
    }
  }

  if (!(await pathExists(historyFile))) {
    await writeAtomic(historyFile, HISTORY_HEADER(id));
  }
  if (!(await pathExists(manifestFile))) {
    await writeAtomic(manifestFile, "");
  }

  if (isInside(cwd, historyRoot)) {
    const gitignore = path.join(historyRoot, ".gitignore");
    const scannerIgnore = path.join(historyRoot, ".ignore");
    if (!(await pathExists(gitignore))) {
      await writeAtomic(gitignore, ["files/", "entries/", "*.jsonl", "*.archived", "*.tmp-*", ""].join("\n"));
    }
    if (!(await pathExists(scannerIgnore))) {
      await writeAtomic(scannerIgnore, ["files/", "entries/", "*.jsonl", "*.archived", "*.tmp-*", ""].join("\n"));
    }
  }

  return { id, entriesDirectory, filesDirectory, historyFile, manifestFile };
}

function historyLine(entry) {
  const versionText =
    Number.isInteger(entry.oldVersion) && Number.isInteger(entry.newVersion)
      ? ` | version: v${entry.oldVersion} → v${entry.newVersion}`
      : "";
  return (
    `- ${entry.createdAt} | ARCHIVED | ` +
    `\`${entry.originalPath}\` → \`${entry.replacementPath}\` | ` +
    `${entry.summary} | id: \`${entry.id}\` | sha256: \`${entry.originalSha256.slice(0, 16)}…\`` +
    `${versionText}\n`
  );
}

async function appendArchiveRecord(layout, entry) {
  await fs.appendFile(layout.manifestFile, `${JSON.stringify({ event: "archived", ...entry })}\n`, "utf8");
  await fs.appendFile(layout.historyFile, historyLine(entry), "utf8");
}

async function appendEvent(layout, event, line) {
  await fs.appendFile(layout.manifestFile, `${JSON.stringify(event)}\n`, "utf8");
  await fs.appendFile(layout.historyFile, `${line}\n`, "utf8");
}

function archiveRelativePath(originalRelativePath, entryId, fileName) {
  const directory = path.posix.dirname(normalizeSlashes(originalRelativePath));
  const archivedName = `${entryId}__${fileName}.archived`;
  return directory === "." ? path.posix.join("files", archivedName) : path.posix.join("files", directory, archivedName);
}

async function copyAndVerify(source, destination, expectedHash, containmentRoot) {
  await fs.mkdir(path.dirname(destination), { recursive: true });
  if (
    containmentRoot &&
    !(await isFilesystemPathInside(containmentRoot, path.dirname(destination)))
  ) {
    throw new Error("archive destination escapes the managed history root through a symlink");
  }
  const temporary = `${destination}.tmp-${process.pid}-${Date.now().toString(36)}`;
  await fs.copyFile(source, temporary);
  try {
    const copiedHash = await hashFile(temporary);
    if (copiedHash !== expectedHash) {
      throw new Error(`archive verification failed for ${path.basename(source)}`);
    }
    await fs.rename(temporary, destination);
  } catch (error) {
    await fs.rm(temporary, { force: true }).catch(() => undefined);
    throw error;
  }
}

/**
 * Archive one confirmed superseded file. The replacement must already exist.
 * The old file is deleted only after its archive copy and pending metadata are durable.
 */
async function archiveOne({ cwd, historyRoot, config, candidate, replacementPath, replacementSha256 }) {
  const source = path.resolve(candidate.path);
  const replacement = path.resolve(replacementPath);
  if (!isInside(cwd, source) || source === replacement) {
    return { status: "skipped", source, warning: "candidate is outside the workspace or equals the replacement" };
  }

  const originalRelative = normalizeRelativePath(cwd, source);
  if (isExcluded(originalRelative, config)) {
    return { status: "skipped", source, warning: `excluded path was preserved: ${originalRelative}` };
  }

  let stat;
  try {
    stat = await fs.lstat(source);
  } catch {
    return { status: "skipped", source, warning: `candidate no longer exists: ${originalRelative}` };
  }

  if (!stat.isFile() || stat.isSymbolicLink()) {
    return { status: "skipped", source, warning: `non-regular file was preserved: ${originalRelative}` };
  }
  if (!(await isFilesystemPathInside(cwd, source))) {
    return { status: "skipped", source, warning: "candidate escapes the workspace through a symlink" };
  }
  if (stat.size > config.lifecycle.maxArchiveFileBytes) {
    return {
      status: "skipped",
      source,
      warning: `file exceeds maxArchiveFileBytes and was preserved: ${originalRelative}`,
    };
  }

  const replacementRelative = normalizeRelativePath(cwd, replacement);
  const originalSha256 = await hashFile(source);
  const createdAt = new Date().toISOString();
  const id = createEntryId({
    createdAt,
    originalPath: originalRelative,
    replacementPath: replacementRelative,
    originalSha256,
  });
  const summary = await summarizeFile(
    source,
    candidate.summary,
    config.lifecycle.maxSummaryLength,
  );
  const archiveRelative = archiveRelativePath(originalRelative, id, path.basename(source));
  const archivePath = path.join(historyRoot, ...archiveRelative.split("/"));

  const layout = await ensureHistoryLayout(cwd, historyRoot, config);
  const pendingMetadataPath = path.join(layout.entriesDirectory, `${id}.pending.json`);
  const finalMetadataPath = path.join(layout.entriesDirectory, `${id}.json`);

  const entry = {
    schemaVersion: 1,
    id,
    createdAt,
    projectId: layout.id,
    reason: candidate.reason,
    originalPath: originalRelative,
    replacementPath: replacementRelative,
    archivePath: archiveRelative,
    summary,
    originalSha256,
    replacementSha256: replacementSha256 ?? null,
    originalBytes: stat.size,
    oldVersion: Number.isInteger(candidate.oldVersion) ? candidate.oldVersion : null,
    newVersion: Number.isInteger(candidate.newVersion) ? candidate.newVersion : null,
  };

  await copyAndVerify(source, archivePath, originalSha256, historyRoot);
  await writeAtomic(pendingMetadataPath, `${JSON.stringify({ ...entry, state: "copy-verified" }, null, 2)}\n`);

  const sourceStillSafe =
    (await isFilesystemPathInside(cwd, source)) &&
    (await hashFile(source).catch(() => null)) === originalSha256;
  if (!sourceStillSafe) {
    const copyOnlyPath = path.join(layout.entriesDirectory, `${id}.copy-only.json`);
    await fs.rename(pendingMetadataPath, copyOnlyPath).catch(() => undefined);
    return {
      status: "copy-only",
      source,
      archivePath,
      warning:
        `archive copy created but the active original changed or escaped containment before removal: ` +
        `${originalRelative}`,
    };
  }

  try {
    await fs.unlink(source);
  } catch (error) {
    const copyOnlyPath = path.join(layout.entriesDirectory, `${id}.copy-only.json`);
    await fs.rename(pendingMetadataPath, copyOnlyPath).catch(() => undefined);
    return {
      status: "copy-only",
      source,
      archivePath,
      warning: `archive copy created but active original could not be removed: ${originalRelative} (${error instanceof Error ? error.message : String(error)})`,
    };
  }

  let metadataWarning;
  try {
    await fs.rename(pendingMetadataPath, finalMetadataPath);
  } catch (error) {
    try {
      await writeAtomic(finalMetadataPath, `${JSON.stringify(entry, null, 2)}\n`);
      await fs.rm(pendingMetadataPath, { force: true });
    } catch (fallbackError) {
      metadataWarning =
        `file archived, but final entry metadata could not be committed; pending metadata remains at ` +
        `${normalizeSlashes(path.relative(historyRoot, pendingMetadataPath))}: ` +
        `${fallbackError instanceof Error ? fallbackError.message : String(fallbackError)}`;
    }
  }

  let ledgerWarning;
  if (!metadataWarning) {
    try {
      await appendArchiveRecord(layout, entry);
    } catch (error) {
      ledgerWarning =
        `file archived, but the human/machine ledger append failed; ` +
        `entry metadata remains at ${normalizeSlashes(path.relative(historyRoot, finalMetadataPath))}: ` +
        `${error instanceof Error ? error.message : String(error)}`;
    }
  }

  return {
    status: metadataWarning ? "archived-pending-metadata" : "archived",
    source,
    archivePath,
    entry,
    warning: metadataWarning ?? ledgerWarning,
  };
}

export async function archiveCandidates({ cwd, config, candidates, replacementPath }) {
  const historyRoot = resolveHistoryRoot(cwd, config);
  let replacementSha256 = null;
  try {
    if (!(await isFilesystemPathInside(cwd, replacementPath))) {
      throw new Error("replacement escapes the workspace through a symlink");
    }
    const replacementStat = await fs.lstat(replacementPath);
    if (!replacementStat.isFile() || replacementStat.isSymbolicLink()) {
      return {
        historyRoot,
        archived: [],
        warnings: [
          `Superseded files were preserved because the successful write target is not a regular file: ` +
            `${normalizeRelativePath(cwd, replacementPath)}`,
        ],
      };
    }
    if (replacementStat.size <= config.lifecycle.maxArchiveFileBytes) {
      replacementSha256 = await hashFile(replacementPath);
    }
  } catch (error) {
    return {
      historyRoot,
      archived: [],
      warnings: [
        `Superseded files were preserved because the replacement could not be verified after write: ` +
          `${normalizeRelativePath(cwd, replacementPath)} (` +
          `${error instanceof Error ? error.message : String(error)})`,
      ],
    };
  }

  const archived = [];
  const warnings = [];
  for (const candidate of candidates) {
    try {
      const result = await archiveOne({
        cwd,
        historyRoot,
        config,
        candidate,
        replacementPath,
        replacementSha256,
      });
      if (result.status === "archived" || result.status === "archived-pending-metadata") {
        archived.push(result.entry);
      }
      if (result.warning) warnings.push(result.warning);
    } catch (error) {
      warnings.push(
        `superseded file was preserved because archival failed: ` +
          `${normalizeRelativePath(cwd, candidate.path)} (${error instanceof Error ? error.message : String(error)})`,
      );
    }
  }

  return { historyRoot, archived, warnings };
}

export async function listHistoryEntries(cwd, config) {
  const historyRoot = resolveHistoryRoot(cwd, config);
  const entriesDirectory = path.join(historyRoot, "entries");
  let names;
  try {
    if (!(await isFilesystemPathInside(historyRoot, entriesDirectory))) {
      return { historyRoot, entries: [] };
    }
    names = await fs.readdir(entriesDirectory, { withFileTypes: true });
  } catch {
    return { historyRoot, entries: [] };
  }

  const entries = [];
  const expectedProjectId = projectId(cwd);
  for (const directoryEntry of names) {
    const name = directoryEntry.name;
    if (
      !directoryEntry.isFile() ||
      directoryEntry.isSymbolicLink() ||
      !name.endsWith(".json") ||
      name.endsWith(".pending.json") ||
      name.endsWith(".copy-only.json")
    ) {
      continue;
    }
    try {
      const parsed = JSON.parse(await fs.readFile(path.join(entriesDirectory, name), "utf8"));
      const expectedId = name.slice(0, -".json".length);
      validateHistoryEntry(parsed, { expectedId, expectedProjectId });
      entries.push(parsed);
    } catch {
      // One malformed entry must not make all history unreadable.
    }
  }

  entries.sort((left, right) => String(right.createdAt).localeCompare(String(left.createdAt)));
  return { historyRoot, entries };
}

async function createPreRestoreSafetyCopy({ cwd, config, historyRoot, destination, incomingEntry }) {
  const stat = await fs.lstat(destination);
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new Error("--force can only replace an existing regular, non-symlink file");
  }
  if (stat.size > config.lifecycle.maxArchiveFileBytes) {
    throw new Error(
      `--force refused because the existing destination exceeds maxArchiveFileBytes; ` +
        `move or back it up manually first`,
    );
  }

  const layout = await ensureHistoryLayout(cwd, historyRoot, config);
  const originalRelative = normalizeRelativePath(cwd, destination);
  const originalSha256 = await hashFile(destination);
  const createdAt = new Date().toISOString();
  const safetyId = createEntryId({
    createdAt,
    originalPath: originalRelative,
    replacementPath: originalRelative,
    originalSha256,
  });
  const archiveRelative = archiveRelativePath(originalRelative, safetyId, path.basename(destination));
  const archivePath = path.join(historyRoot, ...archiveRelative.split("/"));
  await copyAndVerify(destination, archivePath, originalSha256, historyRoot);

  const safetyEntry = {
    schemaVersion: 1,
    id: safetyId,
    createdAt,
    projectId: layout.id,
    reason: "restore-overwrite-safety-copy",
    originalPath: originalRelative,
    replacementPath: originalRelative,
    archivePath: archiveRelative,
    summary: sanitizeSummary(
      `Safety copy made before restoring archive ID ${incomingEntry.id}`,
      config.lifecycle.maxSummaryLength,
    ),
    originalSha256,
    replacementSha256: incomingEntry.originalSha256 ?? null,
    originalBytes: stat.size,
    oldVersion: null,
    newVersion: null,
    relatedArchiveId: incomingEntry.id,
  };

  const metadataPath = path.join(layout.entriesDirectory, `${safetyId}.json`);
  await writeAtomic(metadataPath, `${JSON.stringify(safetyEntry, null, 2)}\n`);
  try {
    await appendArchiveRecord(layout, safetyEntry);
  } catch (error) {
    await fs.rm(metadataPath, { force: true }).catch(() => undefined);
    await fs.rm(archivePath, { force: true }).catch(() => undefined);
    throw new Error(
      `could not record the pre-restore safety copy: ` +
        `${error instanceof Error ? error.message : String(error)}`,
    );
  }

  return safetyEntry;
}

export async function restoreHistoryEntry({ cwd, config, id, force = false }) {
  const historyRoot = resolveHistoryRoot(cwd, config);
  assertEntryId(id);
  const metadataPath = path.join(historyRoot, "entries", `${id}.json`);
  const metadataStat = await fs.lstat(metadataPath);
  if (
    !metadataStat.isFile() ||
    metadataStat.isSymbolicLink() ||
    !(await isFilesystemPathInside(historyRoot, metadataPath))
  ) {
    throw new Error("history entry metadata is not a regular file");
  }
  const entry = JSON.parse(await fs.readFile(metadataPath, "utf8"));
  validateHistoryEntry(entry, { expectedId: id, expectedProjectId: projectId(cwd) });

  const destination = path.resolve(cwd, entry.originalPath);
  if (!isInside(cwd, destination)) throw new Error("history entry resolves outside the active workspace");
  if (!(await isFilesystemPathInside(cwd, destination, { allowMissingLeaf: true }))) {
    throw new Error("restore target escapes the workspace through a symlink");
  }
  const destinationExists = await pathExists(destination);
  if (!force && destinationExists) {
    throw new Error(`restore target already exists: ${entry.originalPath}; use --force only after reviewing it`);
  }

  const archivePath = resolveStoredPath(historyRoot, entry.archivePath, "archivePath");
  const archiveStat = await fs.lstat(archivePath);
  if (
    !archiveStat.isFile() ||
    archiveStat.isSymbolicLink() ||
    !(await isFilesystemPathInside(historyRoot, archivePath))
  ) {
    throw new Error("archived file is not a regular file inside the managed history root");
  }
  const temporary = `${destination}.restore-${process.pid}-${Date.now().toString(36)}`;
  await fs.mkdir(path.dirname(destination), { recursive: true });
  if (!(await isFilesystemPathInside(cwd, path.dirname(destination)))) {
    throw new Error("restore parent escapes the workspace through a symlink");
  }
  await fs.copyFile(archivePath, temporary);
  const restoredHash = await hashFile(temporary);
  if (restoredHash !== entry.originalSha256) {
    await fs.rm(temporary, { force: true });
    throw new Error("restore verification failed: archived bytes do not match the recorded SHA-256");
  }

  let safetyEntry = null;
  try {
    if (force && destinationExists) {
      safetyEntry = await createPreRestoreSafetyCopy({
        cwd,
        config,
        historyRoot,
        destination,
        incomingEntry: entry,
      });
      await fs.rm(destination, { force: true });
    }
    await fs.rename(temporary, destination);
  } catch (error) {
    await fs.rm(temporary, { force: true }).catch(() => undefined);
    if (safetyEntry && !(await pathExists(destination))) {
      try {
        const safetyArchivePath = path.join(historyRoot, ...String(safetyEntry.archivePath).split("/"));
        await fs.copyFile(safetyArchivePath, destination);
        const rollbackHash = await hashFile(destination);
        if (rollbackHash !== safetyEntry.originalSha256) {
          throw new Error("rollback hash verification failed");
        }
      } catch (rollbackError) {
        throw new Error(
          `restore failed and automatic rollback also failed; recover safety archive ` +
            `${safetyEntry.id} manually: ${rollbackError instanceof Error ? rollbackError.message : String(rollbackError)}`,
          { cause: error },
        );
      }
    }
    throw error;
  }

  const layout = await ensureHistoryLayout(cwd, historyRoot, config);
  const restoredAt = new Date().toISOString();
  await appendEvent(
    layout,
    {
      event: "restored",
      id,
      restoredAt,
      path: entry.originalPath,
      safetyArchiveId: safetyEntry?.id ?? null,
    },
    `- ${restoredAt} | RESTORED | \`${entry.originalPath}\` | archive id: \`${id}\`` +
      (safetyEntry ? ` | replaced file safety id: \`${safetyEntry.id}\`` : ""),
  );

  return { historyRoot, entry, destination, safetyEntry };
}

export async function rebuildHistory(cwd, config) {
  const { historyRoot, entries } = await listHistoryEntries(cwd, config);
  await fs.mkdir(historyRoot, { recursive: true });
  const historyFile = path.join(historyRoot, config.lifecycle.historyFile);
  const lines = [HISTORY_HEADER(projectId(cwd)), ...entries.slice().reverse().map(historyLine)].join("");
  await writeAtomic(historyFile, lines);
  return { historyRoot, historyFile, count: entries.length };
}

export async function pruneHistory({ cwd, config, olderThanDays, apply = false }) {
  const { historyRoot, entries } = await listHistoryEntries(cwd, config);
  const cutoff = Date.now() - olderThanDays * 24 * 60 * 60 * 1000;
  const candidates = entries.filter((entry) => Date.parse(entry.createdAt) < cutoff);
  if (!apply) return { historyRoot, candidates, pruned: [] };

  const layout = await ensureHistoryLayout(cwd, historyRoot, config);
  const pruned = [];
  for (const entry of candidates) {
    validateHistoryEntry(entry, { expectedProjectId: projectId(cwd) });
    const archivePath = resolveStoredPath(historyRoot, entry.archivePath, "archivePath");
    const metadataPath = path.join(historyRoot, "entries", `${entry.id}.json`);
    if (
      (await pathExists(archivePath)) &&
      !(await isFilesystemPathInside(historyRoot, archivePath))
    ) {
      throw new Error(`refusing to prune archive path outside the managed history root: ${entry.id}`);
    }
    await fs.rm(archivePath, { force: true });
    await fs.rm(metadataPath, { force: true });
    const prunedAt = new Date().toISOString();
    await appendEvent(
      layout,
      { event: "pruned", id: entry.id, prunedAt, originalPath: entry.originalPath },
      `- ${prunedAt} | PRUNED | \`${entry.originalPath}\` | archive id: \`${entry.id}\``,
    );
    pruned.push(entry);
  }
  return { historyRoot, candidates, pruned };
}
