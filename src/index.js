import * as fs from "node:fs/promises";
import * as path from "node:path";

import {
  AUTOMATIC_PROJECT_CONFIG,
  CONFIG_RELATIVE_PATH,
  ENABLED_PROJECT_CONFIG,
  fileFamilyKey,
  isExcluded,
  isFilesystemPathInside,
  isInside,
  normalizeConfig,
  normalizeRelativePath,
  normalizeSlashes,
  projectId,
  replacementPlanKey,
  resolveHistoryRoot,
  resolveLocalTarget,
  splitFileName,
  suggestFilename,
} from "./core.js";
import {
  archiveCandidates,
  listHistoryEntries,
  pruneHistory,
  rebuildHistory,
  restoreHistoryEntry,
} from "./history.js";

const EXTENSION_LABEL = "Workspace Governance";
const MAX_TRACKED_CONFIG_ERRORS = 100;

async function pathExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function isRegularFile(filePath) {
  try {
    const stat = await fs.lstat(filePath);
    return stat.isFile() && !stat.isSymbolicLink();
  } catch {
    return false;
  }
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

async function loadProjectConfig(cwd) {
  const configPath = path.join(cwd, CONFIG_RELATIVE_PATH);
  try {
    const raw = JSON.parse(await fs.readFile(configPath, "utf8"));
    return { configPath, config: normalizeConfig(raw), exists: true };
  } catch (error) {
    if (error && typeof error === "object" && error.code === "ENOENT") {
      return { configPath, config: normalizeConfig(null), exists: false };
    }
    throw new Error(
      `Cannot load ${CONFIG_RELATIVE_PATH}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function formatPathForUser(filePath) {
  const home = process.env.HOME || process.env.USERPROFILE;
  if (home && isInside(home, filePath)) {
    const relative = path.relative(home, filePath);
    return normalizeSlashes(path.join("~", relative));
  }
  return normalizeSlashes(filePath);
}

function formatFilenameBlock(cwd, target, suggestion) {
  const requested = normalizeRelativePath(cwd, target);
  const suggested = normalizeRelativePath(cwd, suggestion.suggestedPath);
  return [
    "Workspace Governance blocked a new filename.",
    "",
    `Requested: ${requested}`,
    `Suggested: ${suggested}`,
    "",
    ...suggestion.reasons.map((reason) => `- ${reason}`),
    "",
    "Retry the native write using the suggested path. Existing-file edits are not renamed.",
  ].join("\n");
}

function parseWords(args) {
  return String(args ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}


function deduplicateCandidates(candidates) {
  const seen = new Set();
  const result = [];
  for (const candidate of candidates) {
    const key = path.resolve(candidate.path);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ ...candidate, path: key });
  }
  return result;
}

function pendingWriteKey(cwd, toolCallId) {
  return `${projectId(cwd)}:${String(toolCallId)}`;
}

async function findVersionedPredecessors(cwd, target, config) {
  const targetName = path.basename(target);
  const targetParts = splitFileName(targetName);
  if (!Number.isInteger(targetParts.version)) return { candidates: [], warnings: [] };

  let entries;
  try {
    entries = await fs.readdir(path.dirname(target), { withFileTypes: true });
  } catch (error) {
    if (error && typeof error === "object" && error.code === "ENOENT") {
      return { candidates: [], warnings: [] };
    }
    return {
      candidates: [],
      warnings: [
        `Could not inspect versioned siblings: ${error instanceof Error ? error.message : String(error)}`,
      ],
    };
  }

  const family = fileFamilyKey(targetName);
  const matches = [];
  for (const entry of entries) {
    if (!entry.isFile() || entry.name === targetName) continue;
    const parts = splitFileName(entry.name);
    if (!Number.isInteger(parts.version) || parts.version >= targetParts.version) continue;
    if (fileFamilyKey(entry.name) !== family) continue;

    const candidatePath = path.join(path.dirname(target), entry.name);
    const relative = normalizeRelativePath(cwd, candidatePath);
    if (isExcluded(relative, config)) continue;

    matches.push({
      path: candidatePath,
      reason: "auto-versioned-sibling",
      oldVersion: parts.version,
      newVersion: targetParts.version,
    });
  }

  matches.sort((left, right) => right.oldVersion - left.oldVersion);
  const selected =
    config.lifecycle.versionedSiblingMode === "nearest-older" ? matches.slice(0, 1) : matches;

  if (selected.length > config.lifecycle.maxCandidatesPerWrite) {
    return {
      candidates: [],
      warnings: [
        `Automatic archival found ${selected.length} older versions, above maxCandidatesPerWrite=` +
          `${config.lifecycle.maxCandidatesPerWrite}; no old file was moved. Review and raise the limit deliberately.`,
      ],
    };
  }

  return { candidates: selected, warnings: [] };
}

function resolveSupersededPath(cwd, replacement, supplied) {
  if (typeof supplied !== "string" || supplied.trim().length === 0) {
    throw new Error("supersedes entries must be non-empty paths");
  }

  const value = supplied.trim();
  const resolved = path.isAbsolute(value)
    ? path.resolve(value)
    : value.includes("/") || value.includes("\\")
      ? path.resolve(cwd, value)
      : path.resolve(path.dirname(replacement), value);

  if (!isInside(cwd, resolved)) {
    throw new Error(`superseded path resolves outside the workspace: ${value}`);
  }
  if (resolved === replacement) {
    throw new Error(`replacement cannot supersede itself: ${value}`);
  }
  return resolved;
}

async function validateExplicitCandidates({ cwd, replacement, supersedes, summary, config }) {
  if (!Array.isArray(supersedes) || supersedes.length === 0) {
    throw new Error("supersedes must contain at least one existing file");
  }
  if (supersedes.length > config.lifecycle.maxCandidatesPerWrite) {
    throw new Error(
      `supersedes contains ${supersedes.length} files; maxCandidatesPerWrite is ` +
        `${config.lifecycle.maxCandidatesPerWrite}`,
    );
  }

  const candidates = [];
  for (const supplied of supersedes) {
    const candidatePath = resolveSupersededPath(cwd, replacement, supplied);
    const relative = normalizeRelativePath(cwd, candidatePath);
    if (isExcluded(relative, config)) {
      throw new Error(`superseded path is excluded by policy: ${relative}`);
    }
    if (!(await isRegularFile(candidatePath))) {
      throw new Error(`superseded path is not an existing regular file: ${relative}`);
    }
    if (!(await isFilesystemPathInside(cwd, candidatePath))) {
      throw new Error(`superseded path escapes the workspace through a symlink: ${relative}`);
    }
    candidates.push({
      path: candidatePath,
      reason: "explicit-replacement-plan",
      summary: typeof summary === "string" ? summary : undefined,
    });
  }

  return deduplicateCandidates(candidates);
}


function appendResultText(content, text) {
  return [...content, { type: "text", text }];
}

async function createProjectConfig(cwd, args) {
  const words = new Set(parseWords(args).map((word) => word.toLowerCase()));
  const automatic = words.has("automatic") || words.has("auto");
  const workspace = words.has("workspace");
  const config = clone(automatic ? AUTOMATIC_PROJECT_CONFIG : ENABLED_PROJECT_CONFIG);
  if (workspace) config.lifecycle.archiveLocation = "workspace";

  const configPath = path.join(cwd, CONFIG_RELATIVE_PATH);
  await fs.mkdir(path.dirname(configPath), { recursive: true });
  await fs.writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, { flag: "wx" });
  return { configPath, config, automatic, workspace };
}

async function setConfigEnabled(cwd, enabled) {
  const loaded = await loadProjectConfig(cwd);
  if (!loaded.exists) throw new Error(`Run /wg-init first; ${CONFIG_RELATIVE_PATH} does not exist.`);
  const raw = JSON.parse(await fs.readFile(loaded.configPath, "utf8"));
  raw.enabled = enabled;
  const temporary = `${loaded.configPath}.tmp-${process.pid}-${Date.now().toString(36)}`;
  await fs.writeFile(temporary, `${JSON.stringify(raw, null, 2)}\n`, "utf8");
  await fs.rename(temporary, loaded.configPath);
  return loaded.configPath;
}

function notifyError(ctx, error) {
  ctx.ui.notify(error instanceof Error ? error.message : String(error), "error");
}

/**
 * Public OMP extension entry point.
 *
 * The extension remains inert until a project creates .omp/workspace-governance.json.
 * It wraps native write behavior with tool_call/tool_result hooks rather than replacing
 * OMP's write tool, preserving OMP's native approvals, formatting, diagnostics, and UI.
 */
export default function workspaceGovernance(pi) {
  const z = pi.zod;
  const pendingWrites = new Map();
  const replacementPlans = new Map();
  const projectLocks = new Map();
  const configErrorsShown = new Map();

  function pruneExpiredPlans() {
    const now = Date.now();
    for (const [key, plan] of replacementPlans) {
      if (plan.expiresAt <= now) replacementPlans.delete(key);
    }
  }

  function pruneExpiredPendingWrites() {
    const now = Date.now();
    for (const [key, pending] of pendingWrites) {
      if (pending.expiresAt <= now) pendingWrites.delete(key);
    }
  }

  function withProjectLock(cwd, work) {
    const key = projectId(cwd);
    const previous = projectLocks.get(key) ?? Promise.resolve();
    const current = previous
      .catch(() => undefined)
      .then(work)
      .finally(() => {
        if (projectLocks.get(key) === current) projectLocks.delete(key);
      });
    projectLocks.set(key, current);
    return current;
  }

  function shouldNotifyConfigError(cwd, message) {
    const key = projectId(cwd);
    const repeated = configErrorsShown.get(key) === message;
    configErrorsShown.delete(key);
    configErrorsShown.set(key, message);
    if (configErrorsShown.size > MAX_TRACKED_CONFIG_ERRORS) {
      configErrorsShown.delete(configErrorsShown.keys().next().value);
    }
    return !repeated;
  }
  pi.setLabel(EXTENSION_LABEL);

  pi.registerTool({
    name: "workspace_replacement_plan",
    label: "Plan Workspace Replacement",
    description:
      "Stage an explicit file-replacement relationship. Use this before the native write tool when a new or renamed file supersedes existing files but versioned filenames do not make that relationship deterministic. No file is moved until the replacement write succeeds.",
    parameters: z.object({
      replacement: z.string(),
      supersedes: z.array(z.string()),
      summary: z.string().optional(),
    }),
    approval: "write",
    strict: true,
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const { config } = await loadProjectConfig(ctx.cwd);
      if (!config.enabled || !config.lifecycle.enabled) {
        throw new Error(`Workspace Governance is disabled. Run /wg-init or enable ${CONFIG_RELATIVE_PATH}.`);
      }

      const replacement = resolveLocalTarget(ctx.cwd, params.replacement);
      if (!replacement) throw new Error("replacement must resolve to an ordinary file inside the workspace");
      if (!(await isFilesystemPathInside(ctx.cwd, replacement, { allowMissingLeaf: true }))) {
        throw new Error("replacement escapes the workspace through a symlinked path");
      }
      const replacementRelative = normalizeRelativePath(ctx.cwd, replacement);
      if (isExcluded(replacementRelative, config)) {
        throw new Error(`replacement path is excluded by policy: ${replacementRelative}`);
      }

      const candidates = await validateExplicitCandidates({
        cwd: ctx.cwd,
        replacement,
        supersedes: params.supersedes,
        summary: params.summary,
        config,
      });
      const expiresAt = Date.now() + config.lifecycle.planTtlMinutes * 60 * 1000;
      const key = replacementPlanKey(ctx.cwd, replacement);
      replacementPlans.set(key, { cwd: ctx.cwd, replacement, candidates, expiresAt });

      return {
        content: [
          {
            type: "text",
            text: [
              `Replacement plan staged for ${replacementRelative}.`,
              `${candidates.length} superseded file(s) will be archived only after a successful native write to that path.`,
              `Plan expires at ${new Date(expiresAt).toISOString()}.`,
            ].join("\n"),
          },
        ],
        details: {
          replacement: replacementRelative,
          supersedes: candidates.map((candidate) => normalizeRelativePath(ctx.cwd, candidate.path)),
          expiresAt: new Date(expiresAt).toISOString(),
        },
      };
    },
  });

  pi.on("tool_call", async (event, ctx) => {
    if (event.toolName !== "write") return;

    let loaded;
    try {
      loaded = await loadProjectConfig(ctx.cwd);
      configErrorsShown.delete(projectId(ctx.cwd));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (shouldNotifyConfigError(ctx.cwd, message)) {
        ctx.ui.notify(
          `Workspace Governance is inactive because its config is invalid: ${message}`,
          "warning",
        );
      }
      return {
        block: true,
        reason:
          `Workspace Governance blocked this write because ${CONFIG_RELATIVE_PATH} is invalid. ` +
          message,
      };
    }

    const { config } = loaded;
    if (!config.enabled) return;

    const target = resolveLocalTarget(ctx.cwd, event.input?.path);
    if (!target) return;
    const relative = normalizeRelativePath(ctx.cwd, target);
    if (isExcluded(relative, config)) return;

    const existedBefore = await pathExists(target);
    if (!(await isFilesystemPathInside(ctx.cwd, target, { allowMissingLeaf: !existedBefore }))) {
      return {
        block: true,
        reason:
          `Workspace Governance blocked a path that escapes the workspace through a symlink: ${relative}`,
      };
    }
    if (!existedBefore && config.naming.mode !== "off") {
      const suggestion = suggestFilename(ctx.cwd, target, config);
      if (suggestion) {
        const reason = formatFilenameBlock(ctx.cwd, target, suggestion);
        if (config.naming.mode === "block") return { block: true, reason };
        ctx.ui.notify(reason, "warning");
      }
    }

    if (!config.lifecycle.enabled) return;
    pruneExpiredPlans();
    pruneExpiredPendingWrites();

    const warnings = [];
    let candidates = [];
    let planKey;

    const key = replacementPlanKey(ctx.cwd, target);
    const explicitPlan = replacementPlans.get(key);
    if (explicitPlan && explicitPlan.expiresAt > Date.now()) {
      candidates.push(...explicitPlan.candidates);
      planKey = key;
    }

    if (!existedBefore && config.lifecycle.autoArchiveVersionedSiblings) {
      const automatic = await findVersionedPredecessors(ctx.cwd, target, config);
      warnings.push(...automatic.warnings);
      const availableSlots = Math.max(0, config.lifecycle.maxCandidatesPerWrite - candidates.length);
      if (automatic.candidates.length > availableSlots) {
        warnings.push(
          `Automatic candidates were skipped because the explicit replacement plan already uses ` +
            `${candidates.length}/${config.lifecycle.maxCandidatesPerWrite} archive slots.`,
        );
      } else {
        candidates.push(...automatic.candidates);
      }
    }

    candidates = deduplicateCandidates(candidates);
    if (candidates.length === 0 && warnings.length === 0) return;

    pendingWrites.set(pendingWriteKey(ctx.cwd, event.toolCallId), {
      cwd: ctx.cwd,
      target,
      relative,
      config,
      candidates,
      warnings,
      planKey,
      expiresAt: Date.now() + 30 * 60 * 1000,
    });
  });

  pi.on("tool_result", async (event, ctx) => {
    if (event.toolName !== "write") return;
    const key = pendingWriteKey(ctx.cwd, event.toolCallId);
    const pending = pendingWrites.get(key);
    if (!pending) return;
    pendingWrites.delete(key);

    if (event.isError) return;
    if (pending.planKey) replacementPlans.delete(pending.planKey);

    const notes = [...pending.warnings];
    let archived = [];
    let historyRoot;

    if (pending.candidates.length > 0) {
      try {
        const result = await withProjectLock(pending.cwd, () =>
          archiveCandidates({
            cwd: pending.cwd,
            config: pending.config,
            candidates: pending.candidates,
            replacementPath: pending.target,
          }),
        );
        archived = result.archived;
        historyRoot = result.historyRoot;
        notes.push(...result.warnings);
      } catch (error) {
        notes.push(
          `Workspace Governance could not complete archival after the native write. ` +
            `No archival outcome is being claimed; inspect the old files and history before retrying. ` +
            `(${error instanceof Error ? error.message : String(error)})`,
        );
      }
    }

    if (archived.length > 0) {
      notes.unshift(
        `Workspace Governance archived ${archived.length} superseded file(s) after writing ${pending.relative}.`,
      );
      notes.push(`History: ${formatPathForUser(historyRoot)}`);
      ctx.ui.notify(
        `Archived ${archived.length} superseded file(s); use /wg-history to review them.`,
        "info",
      );
    } else if (notes.length > 0) {
      ctx.ui.notify("Workspace Governance preserved old files; review the write result for details.", "warning");
    }

    if (notes.length === 0) return;
    return { content: appendResultText(event.content, notes.join("\n")) };
  });

  pi.registerCommand("wg-init", {
    description:
      "Create project config. Add 'automatic' to auto-archive older .vN siblings; add 'workspace' to keep history inside the project.",
    handler: async (args, ctx) => {
      try {
        const result = await createProjectConfig(ctx.cwd, args);
        ctx.ui.notify(
          [
            `Created ${normalizeRelativePath(ctx.cwd, result.configPath)}.`,
            result.automatic
              ? "Automatic versioned-sibling archival is enabled."
              : "Safe mode is enabled: use workspace_replacement_plan for file replacements.",
            result.workspace
              ? "History is stored inside .workspace-history (excluded by default)."
              : "History is stored outside the workspace by project ID.",
          ].join("\n"),
          "info",
        );
      } catch (error) {
        if (error && typeof error === "object" && error.code === "EEXIST") {
          ctx.ui.notify(`${CONFIG_RELATIVE_PATH} already exists; it was not overwritten.`, "warning");
          return;
        }
        notifyError(ctx, error);
      }
    },
  });

  pi.registerCommand("wg-enable", {
    description: "Enable Workspace Governance in the current project config.",
    handler: async (_args, ctx) => {
      try {
        await setConfigEnabled(ctx.cwd, true);
        ctx.ui.notify("Workspace Governance enabled for this project.", "info");
      } catch (error) {
        notifyError(ctx, error);
      }
    },
  });

  pi.registerCommand("wg-disable", {
    description: "Disable Workspace Governance without deleting its config or history.",
    handler: async (_args, ctx) => {
      try {
        await setConfigEnabled(ctx.cwd, false);
        ctx.ui.notify("Workspace Governance disabled for this project.", "info");
      } catch (error) {
        notifyError(ctx, error);
      }
    },
  });

  pi.registerCommand("wg-status", {
    description: "Show project policy, archive location, and history count.",
    handler: async (_args, ctx) => {
      try {
        const loaded = await loadProjectConfig(ctx.cwd);
        if (!loaded.exists) {
          ctx.ui.notify(`Not configured. Run /wg-init or /wg-init automatic.`, "info");
          return;
        }
        const { historyRoot, entries } = await listHistoryEntries(ctx.cwd, loaded.config);
        ctx.ui.notify(
          [
            `enabled=${loaded.config.enabled}`,
            `naming=${loaded.config.naming.mode}`,
            `autoVersioned=${loaded.config.lifecycle.autoArchiveVersionedSiblings}`,
            `versionedMode=${loaded.config.lifecycle.versionedSiblingMode}`,
            `archiveLocation=${loaded.config.lifecycle.archiveLocation}`,
            `historyEntries=${entries.length}`,
            `historyRoot=${formatPathForUser(historyRoot)}`,
          ].join("\n"),
          "info",
        );
      } catch (error) {
        notifyError(ctx, error);
      }
    },
  });

  pi.registerCommand("wg-history", {
    description: "Show recent archived-file records. Usage: /wg-history [limit]",
    handler: async (args, ctx) => {
      try {
        const { config } = await loadProjectConfig(ctx.cwd);
        const requested = Number.parseInt(parseWords(args)[0] ?? "10", 10);
        const limit = Number.isInteger(requested) ? Math.min(25, Math.max(1, requested)) : 10;
        const { historyRoot, entries } = await listHistoryEntries(ctx.cwd, config);
        if (entries.length === 0) {
          ctx.ui.notify(`No archived entries. History root: ${formatPathForUser(historyRoot)}`, "info");
          return;
        }
        const lines = entries.slice(0, limit).map(
          (entry) => `${entry.id} | ${entry.originalPath} → ${entry.replacementPath} | ${entry.summary}`,
        );
        ctx.ui.notify(
          [`Recent workspace history (${Math.min(limit, entries.length)}/${entries.length}):`, ...lines].join("\n"),
          "info",
        );
      } catch (error) {
        notifyError(ctx, error);
      }
    },
  });

  pi.registerCommand("wg-restore", {
    description: "Restore an archived file by ID. Usage: /wg-restore <id> [--force]",
    handler: async (args, ctx) => {
      try {
        const words = parseWords(args);
        const id = words.find((word) => !word.startsWith("--"));
        if (!id) throw new Error("Usage: /wg-restore <id> [--force]");
        const force = words.includes("--force");
        const { config } = await loadProjectConfig(ctx.cwd);
        const result = await withProjectLock(ctx.cwd, () =>
          restoreHistoryEntry({ cwd: ctx.cwd, config, id, force }),
        );
        ctx.ui.notify(`Restored ${result.entry.originalPath} from archive ID ${id}.`, "info");
      } catch (error) {
        notifyError(ctx, error);
      }
    },
  });

  pi.registerCommand("wg-rebuild-history", {
    description: "Rebuild the human-readable HISTORY.md from verified entry metadata.",
    handler: async (_args, ctx) => {
      try {
        const { config } = await loadProjectConfig(ctx.cwd);
        const result = await withProjectLock(ctx.cwd, () => rebuildHistory(ctx.cwd, config));
        ctx.ui.notify(
          `Rebuilt ${formatPathForUser(result.historyFile)} from ${result.count} metadata entries.`,
          "info",
        );
      } catch (error) {
        notifyError(ctx, error);
      }
    },
  });

  pi.registerCommand("wg-prune", {
    description: "Preview or apply history retention. Usage: /wg-prune --days <N> [--apply]",
    handler: async (args, ctx) => {
      try {
        const words = parseWords(args);
        const daysIndex = words.indexOf("--days");
        if (daysIndex < 0 || !words[daysIndex + 1]) {
          throw new Error("Usage: /wg-prune --days <N> [--apply]");
        }
        const olderThanDays = Number.parseInt(words[daysIndex + 1], 10);
        if (!Number.isInteger(olderThanDays) || olderThanDays < 1 || olderThanDays > 36500) {
          throw new Error("--days must be an integer from 1 to 36500");
        }
        const apply = words.includes("--apply");
        const { config } = await loadProjectConfig(ctx.cwd);
        const result = await withProjectLock(ctx.cwd, () =>
          pruneHistory({ cwd: ctx.cwd, config, olderThanDays, apply }),
        );
        ctx.ui.notify(
          apply
            ? `Pruned ${result.pruned.length} archive entries older than ${olderThanDays} days.`
            : `Dry run: ${result.candidates.length} archive entries are older than ${olderThanDays} days. Add --apply to delete them.`,
          apply ? "warning" : "info",
        );
      } catch (error) {
        notifyError(ctx, error);
      }
    },
  });
}
