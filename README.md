<div align="center">
<img width="100%" alt="Dark navy, cobalt, and emerald wave pattern" src="https://capsule-render.vercel.app/api?type=waving&height=120&section=header&color=0:0B1220,55:123866,100:0D7A5F">
</div>

<table>
<tr>
<td width="72%" valign="middle">
<h1>OMP Workspace Governance</h1>
<p><strong>An opt-in <a href="https://omp.sh/">Oh My Pi</a> extension for keeping AI-authored workspaces small, understandable, and reversible.</strong></p>
</td>
<td width="28%" align="right" valign="middle">
<strong>OH MY PI</strong><br>
<code>EXTENSION</code>
</td>
</tr>
<tr>
<td colspan="2" align="center">
<a href="https://github.com/Zerolitter/OMP-Workspace-Governance/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Zerolitter/OMP-Workspace-Governance/actions/workflows/ci.yml/badge.svg"></a>
<a href="https://omp.sh/"><img alt="OMP 18.x" src="https://img.shields.io/badge/OMP-18.x-123866"></a>
<a href="https://nodejs.org/"><img alt="Node.js 20+" src="https://img.shields.io/badge/Node.js-20%2B-0D7A5F?logo=node.js&logoColor=white"></a>
<a href="LICENSE"><img alt="License: Apache 2.0" src="https://img.shields.io/badge/License-Apache%202.0-2563A8.svg"></a>
</td>
</tr>
</table>

> [!IMPORTANT]
> The extension contains no project files and makes no network or external model calls. It ships generic source, synthetic tests, example configuration, and documentation only.

## 🧠 Bundled agent skill

Linking the extension also exposes the [`workspace-governance`](skills/workspace-governance/SKILL.md) skill. OMP loads it on demand when an agent works with governed filenames, replacement plans, archive IDs, restores, pruning, or scanner exclusions.

| Discovery | Usage |
|---|---|
| Automatic when the skill description matches the task | Ask naturally about naming, replacing, archiving, or restoring files |
| Explicit through OMP's skill command | `/skill:workspace-governance` |

The skill teaches the operational workflow, including when to call `workspace_replacement_plan`, why superseded files must not be deleted manually, and which tool results prove that verified archival completed.

<table>
<tr>
<td width="50%" valign="top">
<h2>ℹ️ Why this helps</h2>
<ul>
<li>Smaller active file sets for faster scans, diagnostics, language servers, and search.</li>
<li>One obvious current artifact instead of several stale candidates.</li>
<li>Cleaner filenames for prompts, reviews, commits, and logs.</li>
<li>Human-readable history plus machine-readable JSONL provenance.</li>
<li>SHA-256 verification before an old active file is removed.</li>
<li>Restoration by archive ID and dry-run retention pruning.</li>
<li>No telemetry, network requests, or external model calls for summaries.</li>
</ul>
</td>
<td width="50%" valign="top">
<h2>🛡️ Safety model</h2>
<ul>
<li>Disabled until a project creates <code>.omp/workspace-governance.json</code>.</li>
<li>Uses <code>tool_call</code> and <code>tool_result</code> hooks around OMP's native <code>write</code>.</li>
<li>Old files move only after confirmed write success and SHA-256 verification.</li>
<li>Containment checks reject symlinked path escapes.</li>
<li>Oversized, excluded, missing, symlinked, and non-regular files are preserved.</li>
<li>Pruning defaults to a dry run.</li>
<li>Forced restore first creates a verified safety archive.</li>
</ul>
</td>
</tr>
</table>

## ⚙️ What it does

```mermaid
%%{init: {"flowchart": {"nodeSpacing": 20, "rankSpacing": 26, "diagramPadding": 8, "curve": "basis"}, "themeVariables": {"fontSize": "14px"}}}%%
flowchart TB
    request["📝 Native OMP<br/>write request"]
    policy{"🛡️ New filename policy<br/>block, warn, or pass?"}
    blocked["⛔ Write blocked<br/>concise filename suggested"]
    native["✏️ Native OMP write<br/>runs normally"]
    result{"Native write result"}
    failed["❌ Failed write"]
    untouched["🔒 Old files remain<br/>untouched"]
    success["✅ Successful write"]
    signal{"Confirmed replacement signal?"}
    versioned["🔁 Automatic versioned sibling<br/>worker.v2.js supersedes worker.v1.js"]
    explicit["📋 Explicit renamed replacement<br/>workspace_replacement_plan"]
    copy["📁 Copy old file to history"]
    verify["🔐 Verify SHA-256"]
    metadata["📄 Write entry metadata"]
    remove["🗑️ Remove old active copy"]
    ledger["📖 Append HISTORY.md<br/>and manifest.jsonl"]

    request --> policy
    policy -- "block" --> blocked
    policy -- "warn or pass" --> native
    native --> result
    result -- "failed" --> failed --> untouched
    result -- "successful" --> success --> signal
    signal -- "versioned sibling" --> versioned --> archiveFlow
    signal -- "declared rename" --> explicit --> archiveFlow

    subgraph archiveFlow["Verified archive lifecycle"]
        direction LR
        copy --> verify --> metadata --> remove --> ledger
    end

    classDef entry fill:#111c2d,stroke:#58a6ff,color:#f0f6fc,stroke-width:2px
    classDef policy fill:#0d2038,stroke:#58a6ff,color:#f0f6fc,stroke-width:2px
    classDef safe fill:#0b2d24,stroke:#3fb950,color:#f0f6fc,stroke-width:2px
    classDef danger fill:#3a151b,stroke:#f85149,color:#f0f6fc,stroke-width:2px
    classDef signal fill:#241c35,stroke:#a371f7,color:#f0f6fc,stroke-width:2px
    classDef archive fill:#332a12,stroke:#d29922,color:#f0f6fc,stroke-width:2px
    classDef neutral fill:#161b22,stroke:#8b949e,color:#f0f6fc,stroke-width:2px

    class request entry
    class policy policy
    class native,result,success safe
    class blocked,failed danger
    class signal,versioned,explicit signal
    class copy,verify,metadata,remove,ledger archive
    class untouched neutral
    style archiveFlow fill:#0d1117,stroke:#d29922,color:#f0f6fc
```

> [!NOTE]
> Similar filenames do not prove that one file replaces another. Governance acts only on a versioned sibling rule or an explicit `workspace_replacement_plan`.

## 🏷️ Filename policy

The directory is treated as the namespace.

| | Path |
|---|---|
| ❌ **Bad** | `local-service/model/local-service-model-agent-agent-request.v1.py` |
| ✅ **Suggested** | `local-service/model/agent-request.v1.py` |

- Removes repeated semantic tokens.
- Removes namespace already supplied by parent directories.
- Prefers lowercase kebab-case for new files.
- Preserves compound and version suffixes such as `.v2.py`, `.test.ts`, and `.schema.json`.
- Exempts conventional names such as `README.md`, `package.json`, `index.ts`, and `__init__.py`.
- Never renames an existing file automatically.

Set `naming.mode` to `block`, `warn`, or `off`.

## 🔁 Declaring a renamed replacement

Call `workspace_replacement_plan`, then use OMP's native `write` tool for the replacement:

```json
{
  "replacement": "src/model-selector.js",
  "supersedes": ["src/legacy-selector.js"],
  "summary": "Previous selector implementation."
}
```

The plan expires after the configured TTL. Nothing moves when the plan is created. The old file moves only after the matching write succeeds.

- A basename such as `legacy-selector.js` resolves beside the replacement.
- A path containing `/` or `\` resolves from the workspace root.
- Paths outside the workspace are rejected.

## 🗄️ Archive and provenance

External mode keeps history outside the active scan tree:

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

- The project ID is derived from the normalized workspace root with SHA-256.
- The ledger stores relative paths, bounded summaries, timestamps, sizes, and hashes.
- Absolute workspace paths and duplicate file contents do not enter ledger records.
- The `.archived` suffix keeps history copies out of active language tooling.
- Summaries check, in order: an `@summary:` marker, a Markdown heading, an early source comment, a declaration, then a generic fallback.

## 🚀 Install and initialize

### 1. Link the package

```bash
git clone https://github.com/Zerolitter/OMP-Workspace-Governance.git
omp plugin link /absolute/path/to/OMP-Workspace-Governance
```

### 2. Restart the OMP session

Restart after linking a newly installed extension module.

### 3. Choose a setup mode

| Command | Behavior | Best for |
|---|---|---|
| `/wg-init` | Filename governance is active. Renamed replacements must be declared. | Maximum control. |
| `/wg-init automatic` | Also archives older `.vN` siblings after a successful write. | Versioned working files. |
| `/wg-init automatic workspace` | Stores history in `.workspace-history` inside the project. | Teams that want local history. |

Initialization creates only:

```text
<project>/.omp/workspace-governance.json
```

Each project owns its own policy. External history is recommended when reducing scanner noise is the goal.

## ⌨️ Commands

| Command | Purpose |
|---|---|
| `/wg-init [automatic] [workspace]` | Create opt-in config without overwriting an existing file. |
| `/wg-enable` | Enable the existing project config. |
| `/wg-disable` | Disable enforcement without deleting config or history. |
| `/wg-status` | Show the active policy, archive location, and history count. |
| `/wg-history [limit]` | Show recent archive IDs and short summaries. |
| `/wg-restore <id> [--force]` | Restore an archived file. Force mode first safety-archives the destination. |
| `/wg-rebuild-history` | Rebuild `HISTORY.md` from entry metadata. |
| `/wg-prune --days N [--apply]` | Preview or apply archive retention. |

## 🔧 Configuration

Start from the [safe example](examples/workspace-governance.safe.json) or [automatic example](examples/workspace-governance.automatic.json).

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
| `naming.mode` | `block`, `warn`, or `off` |
| `versionedSiblingMode` | `nearest-older` or `all-older` |
| `externalArchiveRoot` | An absolute path or a path beginning with `~/` |
| `historyFile`, `manifestFile` | Distinct plain filenames |

Use `nearest-older` when several API versions intentionally coexist. Use `all-older` when `.vN` means a revision of the same active artifact.

## 🌐 Scanner exclusions

| External history | Workspace history |
|---|---|
| **Recommended.** Stored outside the workspace, so scanner changes are unnecessary. | Stored in `.workspace-history` and excluded by default. The extension writes `.gitignore` and `.ignore` files inside the history root. |

For diagnostic tools that honor neither exclusion file:

```text
.workspace-history/**
```

The extension also ignores common generated and vendor directories, including `.git`, `.omp`, `node_modules`, `vendor`, `dist`, `build`, `coverage`, `target`, and virtual environments.

## 🔐 Privacy and public-release controls

This package contains no copied workspace, project-specific paths, file contents, prompts, account data, or generated history. `npm run release:audit` enforces an allowlist and checks for private-path, secret, database, archive, and unexpected-file patterns before distribution.

[Privacy statement](PRIVACY.md) · [Security policy](SECURITY.md) · [Public release audit](PUBLIC_RELEASE_AUDIT.md)

## 🧪 Development

```bash
npm test
npm run check
npm pack --dry-run
```

Tests use temporary synthetic workspaces only. CI covers Node.js 20, 22, and 24 on Linux, Windows, and macOS.

## 🧩 Compatibility

Version `0.1.1` targets the OMP 18.x extension model: package `omp.extensions`, `pi.on("tool_call")`, `pi.on("tool_result")`, slash commands, and `pi.registerTool`.

## ⚖️ License and community

Licensed under the [Apache License 2.0](LICENSE).

[Questions and ideas](https://github.com/Zerolitter/OMP-Workspace-Governance/issues) · [Changelog](CHANGELOG.md)

> [!CAUTION]
> OMP extensions run in-process and are not sandboxed. Review filesystem extensions before installing them.

<div align="center">

**Deterministic. Opt-in. Reversible.**

<img width="100%" alt="Dark emerald, cobalt, and navy wave pattern" src="https://capsule-render.vercel.app/api?type=waving&height=90&section=footer&color=0:0D7A5F,45:123866,100:0B1220">

</div>
