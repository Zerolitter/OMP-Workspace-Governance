# OMP Workspace Governance

An opt-in [Oh My Pi](https://omp.sh/) extension for keeping AI-authored workspaces small, understandable, and reversible.

It addresses two common failure modes:

1. New files receive long or repetitive names because the agent repeats the directory namespace inside the filename.
2. A replacement file is created, but the superseded file remains in the active workspace and is scanned again by diagnostics, search, indexing, and future agents.

The extension does **not** contain or require anyone's project files. It ships only generic source code, synthetic tests, configuration examples, and documentation.

## What it does

```text
native OMP write request
        │
        ├─ new filename policy
        │    └─ block or warn on repeated namespace/tokens
        │
        └─ native OMP write runs normally
                 │
                 ├─ failed write → old files remain untouched
                 │
                 └─ successful write
                          │
                          ├─ copy old file to history
                          ├─ verify SHA-256
                          ├─ write entry metadata
                          ├─ remove old active copy
                          └─ append HISTORY.md + manifest.jsonl
```

### Filename policy

The directory is treated as the namespace.

```text
Bad
local-service/model/local-service-model-agent-agent-request.v1.py

Suggested
local-service/model/agent-request.v1.py
```

The policy:

- removes repeated semantic tokens;
- removes namespace already supplied by parent directories;
- prefers lowercase kebab-case for new files;
- preserves version and compound suffixes such as `.v2.py`, `.test.ts`, and `.schema.json`;
- exempts conventional names such as `README.md`, `package.json`, `index.ts`, and `__init__.py`;
- never renames an existing file automatically.

### Superseded-file lifecycle

There are two deterministic ways to identify a replacement:

- **Automatic versioned siblings**: `worker.v2.js` can supersede `worker.v1.js`.
- **Explicit renamed replacement**: the agent calls `workspace_replacement_plan` before writing the new path.

The extension deliberately does **not** use fuzzy filename similarity. Similar names do not prove that one file replaces another.

## Why this helps

For public projects and private workspaces alike, it provides:

- a smaller active file set for agent scans, diagnostics, language servers, and code search;
- one obvious current artifact instead of several stale candidates;
- cleaner filenames that are easier to mention in prompts, reviews, commits, and logs;
- a short human-readable history of what was replaced and why;
- machine-readable JSONL provenance for tooling;
- SHA-256 verification before an old active file is removed;
- restoration by archive ID;
- dry-run retention pruning;
- no telemetry, no network requests, and no external model call for summaries.

The summary written to history is deterministic and bounded. It checks, in order, an `@summary:` marker, a Markdown heading, an early source comment, a declaration, and finally a generic fallback.

## Safety model

The public release is conservative by design:

- The extension is disabled until a project creates `.omp/workspace-governance.json`.
- It uses OMP `tool_call` and `tool_result` hooks instead of replacing OMP's native `write` tool.
- OMP's normal write approval, formatting, diagnostics, renderer, and error behavior remain in control.
- Old files move only after the native write reports success and the replacement is verified as a regular file.
- The archive copy is hashed and verified before the active old file is removed.
- Oversized, excluded, missing, symlinked, or non-regular files are preserved.
- Invalid opt-in configuration blocks native writes until the policy is repaired, instead of silently disabling governance.
- Real filesystem containment checks reject symlinked path escapes for writes, archives, and restores.
- A forced restore first makes a verified safety archive of the current destination.
- Archive pruning is a dry run unless `--apply` is explicitly supplied.
- External history is the recommended default, keeping archived source completely outside the workspace scan tree.

OMP extensions run in-process and are not sandboxed. Review filesystem extensions before installing them.

## Install from this folder

From a terminal, link the extracted package:

```bash
omp plugin link /absolute/path/to/omp-workspace-governance
```

Restart the OMP session after linking a newly installed extension module.

Open the target project and choose one setup mode:

```text
/wg-init
```

Safe mode. Filename governance is active, but replacements must be declared through `workspace_replacement_plan`.

```text
/wg-init automatic
```

Automatic mode. It also archives older `.vN` siblings after a successful replacement write.

```text
/wg-init automatic workspace
```

Automatic mode with history stored in `.workspace-history` inside the project. The default external mode is better when scanner performance is the reason for installing the extension.

The init command creates only:

```text
<project>/.omp/workspace-governance.json
```

The package remains generic and shared; each project owns its own policy.

## Commands

| Command | Purpose |
|---|---|
| `/wg-init [automatic] [workspace]` | Create an opt-in project config without overwriting an existing one. |
| `/wg-enable` | Enable the existing project config. |
| `/wg-disable` | Disable enforcement without deleting config or history. |
| `/wg-status` | Show active policy, archive location, and history count. |
| `/wg-history [limit]` | Show recent archive IDs and short summaries. |
| `/wg-restore <id> [--force]` | Restore an archived file. `--force` safety-archives the current destination first. |
| `/wg-rebuild-history` | Rebuild `HISTORY.md` from entry metadata. |
| `/wg-prune --days N [--apply]` | Preview or apply archive retention. |

## Renamed replacements

For a non-versioned rename, the agent should call:

```json
{
  "replacement": "src/model-selector.js",
  "supersedes": ["src/legacy-selector.js"],
  "summary": "Previous selector implementation."
}
```

through the `workspace_replacement_plan` tool, then use OMP's normal `write` tool for `src/model-selector.js`.

The plan expires after the configured TTL. Nothing is moved when the plan is created. The old file moves only after the matching write succeeds.

Path resolution is deterministic:

- a basename such as `legacy-selector.js` is resolved beside the replacement;
- a path containing `/` or `\` is resolved from the workspace root;
- paths outside the workspace are rejected.

## Archive layout

External mode defaults to:

```text
~/.omp/workspace-governance/projects/<project-id>/
├── HISTORY.md
├── manifest.jsonl
├── entries/
│   └── <archive-id>.json
└── files/
    └── <original-relative-directory>/
        └── <archive-id>__<old-name>.archived
```

The project ID is a short SHA-256-derived identifier for the normalized workspace root. The ledger stores the identifier, relative paths, bounded summaries, timestamps, sizes, and hashes. It does not store the absolute workspace path or duplicate file contents in the ledger.

The `.archived` suffix prevents common language tooling from treating history copies as active `.ts`, `.py`, `.java`, and similar source files.

The extracted `omp-workspace-governance-public-v0.1.0` directory in this development workspace is retained only as ignored reference material. The files at the Git repository root are the implementation source of truth.

## Configuration

See [`examples/workspace-governance.safe.json`](examples/workspace-governance.safe.json) and [`examples/workspace-governance.automatic.json`](examples/workspace-governance.automatic.json).

Important fields:

```json
{
  "enabled": true,
  "naming": {
    "mode": "block",
    "parentDepth": 4,
    "maxFilenameLength": 120
  },
  "lifecycle": {
    "enabled": true,
    "autoArchiveVersionedSiblings": true,
    "versionedSiblingMode": "all-older",
    "archiveLocation": "external",
    "maxArchiveFileBytes": 8388608,
    "maxCandidatesPerWrite": 5,
    "planTtlMinutes": 15
  }
}
```

`naming.mode` accepts `block`, `warn`, or `off`.

If `lifecycle.externalArchiveRoot` is supplied, it must be an absolute path or begin with `~/`. `historyFile` and `manifestFile` must be distinct plain filenames.

`versionedSiblingMode` accepts:

- `nearest-older`: archive only the highest lower version;
- `all-older`: archive all lower versions, bounded by `maxCandidatesPerWrite`.

Use `nearest-older` when several API versions may intentionally coexist. Use `all-older` when `.vN` means "revision of the same active artifact."

## Scanner exclusions

External history requires no project scanner change because it is outside the workspace.

Workspace history is placed in `.workspace-history`, which is included in the extension's default exclusions. The extension also creates `.gitignore` and `.ignore` files inside that history root. A diagnostic tool that ignores neither file should explicitly exclude:

```text
.workspace-history/**
```

The extension itself ignores common generated/vendor areas such as `.git`, `.omp`, `node_modules`, `vendor`, `dist`, `build`, `coverage`, `target`, and virtual environments.

## Public-release privacy

This package contains no copied workspace, project-specific paths, file contents, prompts, account data, or generated history. `npm run release:audit` enforces an allowlist and checks for common private-path, secret, database, archive, and unexpected-file patterns before distribution.

See [`PRIVACY.md`](PRIVACY.md) and [`PUBLIC_RELEASE_AUDIT.md`](PUBLIC_RELEASE_AUDIT.md).

## Development

```bash
npm test
npm run check
npm pack --dry-run
```

The tests use temporary synthetic workspaces only.

## Compatibility

This release targets the current OMP extension model used by OMP 18.x: package `omp.extensions`, `pi.on("tool_call")`, `pi.on("tool_result")`, slash commands, and `pi.registerTool`.

## License

Apache License 2.0
