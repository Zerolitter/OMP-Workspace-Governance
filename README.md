<div align="center">

# OMP Workspace Governance

**Keep the workspace current. Keep history recoverable.**

Deterministic filename policy and verified replacement history for AI-authored workspaces.

[![OMP 18.x](https://img.shields.io/badge/OMP-18.x-123866)](https://omp.sh/)
[![Node.js 20+](https://img.shields.io/badge/Node.js-20%2B-0D7A5F?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Apache 2.0 license](https://img.shields.io/badge/License-Apache%202.0-2563A8.svg)](./LICENSE)
[![CI status](https://github.com/Zerolitter/OMP-Workspace-Governance/actions/workflows/ci.yml/badge.svg)](https://github.com/Zerolitter/OMP-Workspace-Governance/actions/workflows/ci.yml)

`OPT-IN` · `LOCAL` · `WRITE → VERIFY → RESTORE`

</div>

> [!IMPORTANT]
> The extension contains no project files and makes no network or external model calls.
> It ships generic source, synthetic tests, example configuration, and documentation only.

---

## Contents

- [What it does](#what-it-does)
- [Why it helps](#why-it-helps)
- [Safety model](#safety-model)
- [Bundled agent skill](#bundled-agent-skill)
- [Filename policy](#filename-policy)
- [Superseded-file lifecycle](#superseded-file-lifecycle)
- [Declaring a renamed replacement](#declaring-a-renamed-replacement)
- [Archive and provenance](#archive-and-provenance)
- [Deterministic summaries](#deterministic-summaries)
- [Install](#install)
- [Initialize](#initialize)
- [Commands](#commands)
- [Restore](#restore)
- [Retention](#retention)
- [Configuration](#configuration)
- [Version sibling strategies](#version-sibling-strategies)
- [Scanner exclusions](#scanner-exclusions)
- [Privacy and public-release controls](#privacy-and-public-release-controls)
- [Development](#development)
- [Compatibility](#compatibility)
- [License and community](#license-and-community)

---

## What it does

OMP Workspace Governance sits **around** OMP's native `write` tool — it never replaces it. Policy is applied before a write, and archival only happens after a write succeeds, so failures never leave the workspace in a half-migrated state.

```mermaid
flowchart LR
    A["Write request"] --> B{"Filename policy"}
    B -- fails --> X["Blocked / warned"]
    B -- passes --> C["Native OMP write"]
    C --> D{"Write result"}
    D -- failed --> E["Old files untouched"]
    D -- success --> F{"Replacement signal?"}
    F -- versioned sibling --> G["Automatic supersession"]
    F -- declared plan --> H["workspace_replacement_plan"]
    G --> I["Verified archival"]
    H --> I

    classDef neutral fill:#161b22,stroke:#8b949e,color:#f0f6fc;
    classDef policy fill:#102440,stroke:#58a6ff,color:#f0f6fc;
    classDef write fill:#0b2d24,stroke:#3fb950,color:#f0f6fc;
    classDef fail fill:#3a151b,stroke:#f85149,color:#f0f6fc;
    classDef signal fill:#251a38,stroke:#a371f7,color:#f0f6fc;
    classDef archive fill:#33280d,stroke:#d29922,color:#f0f6fc;

    class A neutral;
    class B policy;
    class C,D write;
    class X,E fail;
    class F,G,H signal;
    class I archive;
```

> [!NOTE]
> Similar filenames are not evidence that one file replaces another. Governance only acts on a versioned-sibling rule or an explicit `workspace_replacement_plan` — never on name similarity.

## Why it helps

- Smaller active file sets — faster scans, diagnostics, language servers, and search.
- One obvious current artifact instead of several stale candidates.
- Cleaner filenames in prompts, reviews, commits, and logs.
- Human-readable history (`HISTORY.md`) plus machine-readable provenance (`manifest.jsonl`).
- SHA-256 verification before any old active file is removed.
- Restoration by archive ID, with dry-run retention pruning.
- No telemetry, network requests, or external model calls.

## Safety model

- Disabled by default — activates only after a project creates `.omp/workspace-governance.json`.
- Hooks into `tool_call` / `tool_result` around OMP's native `write` — it doesn't intercept anything else.
- Old files are archived only after the replacement write is confirmed successful *and* SHA-256 verified.
- Containment checks reject symlinked path escapes.
- Oversized, excluded, missing, symlinked, and non-regular files are always preserved as-is.
- Pruning defaults to a dry run — nothing is deleted without `--apply`.
- A forced restore creates a verified safety archive of the current file first.

## Bundled agent skill

Linking the extension exposes the [`workspace-governance`](./skills/workspace-governance/SKILL.md) skill. OMP loads it on demand when an agent works with governed filenames, replacement plans, archive IDs, restores, pruning, or scanner exclusions.

| Discovery | How |
|---|---|
| Automatic | Triggered when the skill description matches the task at hand |
| Explicit | `/skill:workspace-governance` |

The skill teaches the operational workflow: when to call `workspace_replacement_plan`, why superseded files must never be deleted manually, and which tool results prove a verified archive completed.

## Filename policy

The containing directory is treated as the namespace, so the filename shouldn't repeat it.

<table>
<tr><th>Avoid</th><th>Prefer</th></tr>
<tr><td>

```
local-service/
└── model/
    └── local-service-model-agent-agent-request.v1.py
```
The path already says `local-service/model/` — repeating it in the filename is noise.
</td><td>

```
local-service/
└── model/
    └── agent-request.v1.py
```
The directory supplies context; the filename identifies the artifact.
</td></tr>
</table>

The policy:

- removes repeated semantic tokens and namespace already supplied by parent directories;
- prefers lowercase kebab-case for new files;
- preserves version and compound suffixes such as `.v2.py`, `.test.ts`, `.schema.json`;
- exempts conventional names — `README.md`, `package.json`, `index.ts`, `__init__.py`;
- never renames an existing file automatically.

```json
{
  "naming": { "mode": "block" }
}
```

| `naming.mode` | Behavior |
|---|---|
| `block` | Reject a governed filename when policy fails |
| `warn` | Report the problem but allow the write |
| `off` | Disable filename enforcement |

## Superseded-file lifecycle

Workspace Governance avoids fuzzy replacement guessing. There are exactly two deterministic replacement signals:

**1. Automatic versioned sibling** — `worker.v1.js` → `worker.v2.js`. When automatic version lifecycle is enabled, a higher `.vN` sibling may supersede an older version, but only after the new write succeeds.

**2. Explicit renamed replacement** — for files whose relationship can't be inferred from version numbers (e.g. `legacy-selector.js` → `model-selector.js`), the agent must declare the relationship with `workspace_replacement_plan` *before* writing the replacement.

## Declaring a renamed replacement

```json
{
  "replacement": "src/model-selector.js",
  "supersedes": ["src/legacy-selector.js"],
  "summary": "Previous selector implementation."
}
```

Then write `src/model-selector.js` with OMP's normal `write` tool. The plan itself moves nothing — it only records intent, and expires after a configured TTL. If the write fails, the old file is left untouched; only on success does the verified lifecycle run (see [Archive and provenance](#archive-and-provenance)).

**Path resolution:** a bare basename like `legacy-selector.js` resolves beside the replacement; a path containing `/` or `\`, such as `src/legacy-selector.js`, resolves from the workspace root. Paths outside the workspace are rejected.

## Archive and provenance

External history is the recommended default:

```
~/.omp/workspace-governance/projects/<project-id>/
├── HISTORY.md
├── manifest.jsonl
├── entries/
│   └── <archive-id>.json
└── files/
    └── <original-relative-directory>/
        └── <archive-id>__<old-name>.archived
```

| Active workspace | External history |
|---|---|
| Only current source stays active — agents, diagnostics, indexers, and language servers see one clean tree. | Older revisions remain fully recoverable without living inside the active scan tree. |

The project ID is derived from the normalized workspace root via SHA-256. The ledger stores project identifier, relative paths, bounded summaries, timestamps, file sizes, and hashes — it never stores the absolute workspace path or duplicates archived file contents inside ledger records. The `.archived` suffix keeps historical copies from being mistaken for active `.ts`, `.py`, `.java`, `.js`, and similar source files by other tooling.

## Deterministic summaries

No external model is used to summarize archived files. Summaries are generated locally by checking, in order: an `@summary:` marker → a Markdown heading → an early source comment → a declaration → a generic fallback. This makes history summaries deterministic, bounded, local, and reproducible.

## Verified archival

A superseded file is never deleted first — it's archived, verified, and only then removed:

```
successful replacement write
        │
        ▼
copy old file to history ──▶ compute SHA-256 ──▶ verify archive copy
        │
        ▼
write entry metadata ──▶ remove old active copy ──▶ append HISTORY.md + manifest.jsonl
```

If verification can't complete at any step, the old active file is preserved.

## Install

```bash
git clone https://github.com/Zerolitter/OMP-Workspace-Governance.git
omp plugin link /absolute/path/to/OMP-Workspace-Governance
```

Restart the OMP session after linking a newly installed extension module.

## Initialize

Governance is opt-in per project. Initialization creates only `<project>/.omp/workspace-governance.json` — the package itself stays generic and shared; each project owns its own policy.

| Mode | Command | Best for |
|---|---|---|
| Safe | `/wg-init` | Maximum control — filename governance active, renamed replacements must be explicitly declared |
| Automatic | `/wg-init automatic` | Versioned working files — also archives older `.vN` siblings after successful replacement writes |
| Workspace history | `/wg-init automatic workspace` | Projects that want history stored locally, inside `.workspace-history/` |

## Commands

| Command | Purpose |
|---|---|
| `/wg-init [automatic] [workspace]` | Create an opt-in project config without overwriting an existing one |
| `/wg-enable` | Enable the existing project config |
| `/wg-disable` | Disable enforcement without deleting config or history |
| `/wg-status` | Show active policy, archive location, and history count |
| `/wg-history [limit]` | Show recent archive IDs and short summaries |
| `/wg-restore <id> [--force]` | Restore an archived file |
| `/wg-rebuild-history` | Rebuild `HISTORY.md` from entry metadata |
| `/wg-prune --days N [--apply]` | Preview or apply archive retention |

## Restore

```bash
/wg-history                       # view recent history
/wg-restore <archive-id>          # restore an archive
/wg-restore <archive-id> --force  # restore even if the destination already exists
```

A forced restore first creates a verified safety archive of the current destination, then restores the requested archive — so a bad restore is itself recoverable.

## Retention

```bash
/wg-prune --days 30          # preview only — nothing is removed
/wg-prune --days 30 --apply  # apply the reviewed pruning plan
```

Pruning is dry-run by default.

## Configuration

Start from [`examples/workspace-governance.safe.json`](./examples/workspace-governance.safe.json) or [`examples/workspace-governance.automatic.json`](./examples/workspace-governance.automatic.json):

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

| Field | Accepted values |
|---|---|
| `naming.mode` | `block`, `warn`, `off` |
| `versionedSiblingMode` | `nearest-older`, `all-older` |
| `externalArchiveRoot` | Absolute path, or a path beginning with `~/` |
| `historyFile` | Plain filename |
| `manifestFile` | Plain filename (must differ from `historyFile`) |

## Version sibling strategies

| `nearest-older` | `all-older` |
|---|---|
| `worker.v1.js`, `worker.v2.js` *(archived)*, `worker.v3.js` *(new)* — only the highest lower version is archived. Use when several historical or API versions may intentionally coexist. | `worker.v1.js`, `worker.v2.js`, `worker.v3.js` *(all archived)*, `worker.v4.js` *(new)* — all lower versions are archived, bounded by `maxCandidatesPerWrite`. Use when `.vN` represents revisions of the same active artifact. |

## Scanner exclusions

**External history** *(recommended)* keeps history completely outside the project — no scanner changes required.

**Workspace history**, stored in `.workspace-history/`, ships with its own `.gitignore` and `.ignore` files. For tools that honor neither mechanism, exclude it manually:

```
.workspace-history/**
```

The extension also ignores common generated and vendor directories: `.git/`, `.omp/`, `node_modules/`, `vendor/`, `dist/`, `build/`, `coverage/`, `target/`, `venv/`, `.venv/`.

## Privacy and public-release controls

The public package contains no copied workspace, project-specific path, project file content, prompt, account data, or generated project history.

```bash
npm run release:audit
```

The release audit checks an allowlist and searches for common private paths, secrets, database files, archives, and unexpected package contents.

[Privacy statement](./PRIVACY.md) · [Security policy](./SECURITY.md) · [Public release audit](./PUBLIC_RELEASE_AUDIT.md)

## Development

```bash
npm test
npm run check
npm pack --dry-run
```

Tests use temporary synthetic workspaces only.

| Runtime | Platforms |
|---|---|
| Node.js 20 | Linux · Windows · macOS |
| Node.js 22 | Linux · Windows · macOS |
| Node.js 24 | Linux · Windows · macOS |

## Compatibility

Version `0.1.1` targets the OMP 18.x extension model:

```
package omp.extensions
pi.on("tool_call")
pi.on("tool_result")
slash commands
pi.registerTool
```

## License and community

Licensed under the [Apache License 2.0](./LICENSE).

[Questions and ideas](https://github.com/Zerolitter/OMP-Workspace-Governance/issues) · [Changelog](./CHANGELOG.md)

> [!CAUTION]
> OMP extensions run in-process and are not sandboxed. Review filesystem extensions before installing them.

---

<div align="center">

**Keep the workspace current. Keep history recoverable.**
Deterministic · Opt-in · Reversible

</div>
