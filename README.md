# 🛡️ OMP Workspace Governance

> **AI-authored workspaces: small, understandable, reversible.**

An opt-in [Oh My Pi](https://omp.sh/) extension that keeps the active workspace focused on the **current artifact** while preserving superseded work as **verified, restorable history**.

**OMP 18.x** · **Node.js 20+** · **Apache 2.0** · **Opt-in** · **No telemetry**

---

> [!IMPORTANT]
> Workspace Governance contains no project files and makes no network or external model calls.
>
> It ships generic source code, synthetic tests, example configuration, documentation, and the bundled `workspace-governance` agent skill.

---

## 🧠 Bundled agent skill

Linking the extension also exposes:

```text
workspace-governance
```

OMP can load the skill when an agent works with:

- governed filenames;
- replacement plans;
- superseded files;
- archive IDs;
- restores;
- pruning;
- scanner exclusions.

| Discovery | Usage |
|---|---|
| Automatic | Ask naturally about naming, replacing, archiving, restoring, or pruning files |
| Explicit | `/skill:workspace-governance` |

The skill teaches the operational contract, including when to call:

```text
workspace_replacement_plan
```

and why superseded files must **not** be deleted manually.

---

## ✨ Why this exists

AI-assisted workspaces commonly accumulate two forms of noise.

### 1. Repeated namespace

```text
Bad

local-service/model/
└── local-service-model-agent-agent-request.v1.py
```

The directories already provide the namespace.

```text
Better

local-service/model/
└── agent-request.v1.py
```

### 2. Superseded files remain active

```text
worker.v1.js
worker.v2.js
worker.v3.js
```

If `worker.v3.js` is now the active implementation, older revisions can continue appearing in:

- agent scans;
- diagnostics;
- language servers;
- code search;
- indexing;
- future agent context.

Workspace Governance separates the **active workspace** from **historical provenance**.

---

## ⚙️ What it does

```mermaid
flowchart LR

    A["① WRITE REQUEST<br/><br/>Native OMP write"]

    subgraph B["② FILENAME GOVERNANCE"]
        B1["Check new filename"]
        B2["Repeated namespace?"]
        B3["Repeated semantic tokens?"]
        B4["Conventional filename?"]
    end

    subgraph C["③ NATIVE WRITE"]
        C1["OMP write runs normally"]
        C2{"Write result"}
        C3["❌ Failed"]
        C4["✅ Successful"]
    end

    subgraph D["④ REPLACEMENT SIGNAL"]
        D1{"Confirmed replacement?"}
        D2["Automatic versioned sibling"]
        D3["Explicit replacement plan"]
    end

    subgraph E["⑤ VERIFIED ARCHIVE"]
        E1["Copy old file"]
        E2["Verify SHA-256"]
        E3["Write metadata"]
        E4["Remove old active copy"]
        E5["Append HISTORY.md"]
        E6["Append manifest.jsonl"]
    end

    A --> B1

    B1 --> B2
    B1 --> B3
    B1 --> B4

    B2 --> C1
    B3 --> C1
    B4 --> C1

    C1 --> C2

    C2 -->|failed| C3
    C2 -->|successful| C4

    C3 --> F["🔒 Old files remain untouched"]

    C4 --> D1

    D1 -->|versioned sibling| D2
    D1 -->|declared rename| D3
    D1 -->|no replacement| G["Current write completes normally"]

    D2 --> E1
    D3 --> E1

    E1 --> E2
    E2 --> E3
    E3 --> E4
    E4 --> E5
    E5 --> E6

    classDef request fill:#0d2038,stroke:#58a6ff,color:#f0f6fc,stroke-width:2px
    classDef policy fill:#102440,stroke:#58a6ff,color:#f0f6fc,stroke-width:2px
    classDef success fill:#0b2d24,stroke:#3fb950,color:#f0f6fc,stroke-width:2px
    classDef danger fill:#3a151b,stroke:#f85149,color:#f0f6fc,stroke-width:2px
    classDef signal fill:#241c35,stroke:#a371f7,color:#f0f6fc,stroke-width:2px
    classDef archive fill:#332a12,stroke:#d29922,color:#f0f6fc,stroke-width:2px
    classDef neutral fill:#161b22,stroke:#8b949e,color:#f0f6fc,stroke-width:2px

    class A request
    class B1,B2,B3,B4 policy
    class C1,C2,C4 success
    class C3 danger
    class D1,D2,D3 signal
    class E1,E2,E3,E4,E5,E6 archive
    class F,G neutral
```

> [!NOTE]
> **Similar filenames do not prove that one file replaces another.**
>
> Governance acts only when replacement intent is established through:
>
> 1. a recognized versioned sibling rule; or
> 2. an explicit `workspace_replacement_plan`.

---

## 🏷️ Filename policy

The directory is treated as the namespace.

```mermaid
flowchart LR

    A["local-service/model/"] --> B["❌ local-service-model-agent-agent-request.v1.py"]
    A --> C["✅ agent-request.v1.py"]

    classDef bad fill:#3a151b,stroke:#f85149,color:#f0f6fc,stroke-width:2px
    classDef good fill:#0b2d24,stroke:#3fb950,color:#f0f6fc,stroke-width:2px
    classDef path fill:#0d2038,stroke:#58a6ff,color:#f0f6fc,stroke-width:2px

    class A path
    class B bad
    class C good
```

The policy:

- removes repeated semantic tokens;
- removes namespace already supplied by parent directories;
- prefers lowercase kebab-case for new files;
- preserves version and compound suffixes such as:
  - `.v2.py`
  - `.test.ts`
  - `.schema.json`
- exempts conventional names such as:
  - `README.md`
  - `package.json`
  - `index.ts`
  - `__init__.py`
- never renames an existing file automatically.

### Modes

| `naming.mode` | Behavior |
|---|---|
| `block` | Reject a filename when governance fails |
| `warn` | Report the issue but allow the write |
| `off` | Disable filename governance |

---

## 🔁 Replacement signals

There are deliberately only **two deterministic ways** to identify a replacement.

```mermaid
flowchart TB

    A{"Does the new file<br/>replace an active file?"}

    A -->|Recognized .vN relationship| B["🔁 Versioned sibling"]
    A -->|Different filename| C["📋 workspace_replacement_plan"]
    A -->|No proven relationship| D["⛔ Do not archive anything"]

    B --> E["Replacement relationship confirmed"]
    C --> E

    E --> F["Wait for native write result"]

    F -->|failed| G["Keep old file untouched"]
    F -->|successful| H["Begin verified archival"]

    classDef decision fill:#241c35,stroke:#a371f7,color:#f0f6fc,stroke-width:2px
    classDef safe fill:#0b2d24,stroke:#3fb950,color:#f0f6fc,stroke-width:2px
    classDef stop fill:#3a151b,stroke:#f85149,color:#f0f6fc,stroke-width:2px
    classDef neutral fill:#161b22,stroke:#8b949e,color:#f0f6fc,stroke-width:2px

    class A,B,C decision
    class E,F,H safe
    class D stop
    class G neutral
```

### Automatic versioned sibling

For example:

```text
worker.v1.js
worker.v2.js
```

When version lifecycle governance is enabled, `worker.v2.js` can supersede `worker.v1.js`.

The new file must be successfully written before archival begins.

---

## 📋 Renamed replacements

For a relationship that cannot be established through versioning, the agent first calls:

```text
workspace_replacement_plan
```

Example payload:

```json
{
  "replacement": "src/model-selector.js",
  "supersedes": [
    "src/legacy-selector.js"
  ],
  "summary": "Previous selector implementation."
}
```

Then OMP performs its normal write for:

```text
src/model-selector.js
```

The plan itself changes nothing.

```mermaid
sequenceDiagram

    participant Agent
    participant Governance
    participant OMP
    participant Workspace
    participant History

    Agent->>Governance: workspace_replacement_plan
    Governance-->>Agent: Replacement intent registered

    Note over Workspace,History: Nothing has moved yet

    Agent->>OMP: write src/model-selector.js
    OMP->>Workspace: Native write

    alt Write fails
        OMP-->>Governance: failed
        Governance-->>Workspace: Preserve old file
    else Write succeeds
        OMP-->>Governance: successful
        Governance->>History: Copy superseded file
        Governance->>History: Verify SHA-256
        Governance->>History: Write metadata
        Governance->>Workspace: Remove old active copy
        Governance->>History: Append history records
    end
```

The plan expires after the configured TTL.

### Path resolution

A basename such as:

```text
legacy-selector.js
```

is resolved beside the replacement.

A path containing `/` or `\`:

```text
src/legacy-selector.js
```

is resolved from the workspace root.

Paths outside the workspace are rejected.

---

## 🛡️ Safety model

```mermaid
flowchart TB

    A["Governed write"]

    A --> B{"Project opted in?"}
    B -->|No| X["Governance inactive"]
    B -->|Yes| C{"Configuration valid?"}

    C -->|No| Y["⛔ Block governed write"]
    C -->|Yes| D["Run native OMP write"]

    D --> E{"Write successful?"}

    E -->|No| F["🔒 Preserve old files"]
    E -->|Yes| G{"Replacement candidate safe?"}

    G -->|No| H["🔒 Preserve candidate<br/>and report reason"]
    G -->|Yes| I["📁 Copy archive"]

    I --> J{"SHA-256 verified?"}

    J -->|No| H
    J -->|Yes| K["🗑️ Remove old active copy"]

    classDef check fill:#241c35,stroke:#a371f7,color:#f0f6fc,stroke-width:2px
    classDef safe fill:#0b2d24,stroke:#3fb950,color:#f0f6fc,stroke-width:2px
    classDef blocked fill:#3a151b,stroke:#f85149,color:#f0f6fc,stroke-width:2px
    classDef neutral fill:#161b22,stroke:#8b949e,color:#f0f6fc,stroke-width:2px

    class B,C,E,G,J check
    class D,I,K safe
    class Y blocked
    class X,F,H neutral
```

The extension is conservative by design:

- disabled until a project creates `.omp/workspace-governance.json`;
- uses OMP `tool_call` and `tool_result` hooks rather than replacing the native `write` tool;
- preserves OMP's normal approval, formatting, diagnostics, renderer, and error behavior;
- removes old files only after successful native writes;
- verifies archive copies before removal;
- rejects real filesystem containment escapes;
- preserves oversized files;
- preserves excluded files;
- preserves missing files;
- preserves symlinked files;
- preserves non-regular files;
- safety-archives an existing destination before forced restore;
- defaults pruning to dry-run.

> [!CAUTION]
> OMP extensions run in-process and are not sandboxed.
>
> Review filesystem extensions before installing them.

---

## 🗄️ Archive and provenance

External history is the recommended default.

```mermaid
flowchart LR

    subgraph A["ACTIVE WORKSPACE"]
        A1["src/"]
        A2["worker.v3.js"]
        A3["helper.js"]

        A1 --> A2
        A1 --> A3
    end

    subgraph B["EXTERNAL HISTORY"]
        B1["HISTORY.md"]
        B2["manifest.jsonl"]
        B3["entries/"]
        B4["files/"]
        B5["worker.v1.js.archived"]
        B6["worker.v2.js.archived"]

        B4 --> B5
        B4 --> B6
    end

    A2 -. superseded revisions .-> B4

    classDef active fill:#0d2038,stroke:#58a6ff,color:#f0f6fc,stroke-width:2px
    classDef history fill:#332a12,stroke:#d29922,color:#f0f6fc,stroke-width:2px

    class A1,A2,A3 active
    class B1,B2,B3,B4,B5,B6 history
```

Default external layout:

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

The project ID is a short SHA-256-derived identifier for the normalized workspace root.

The ledger stores:

- identifier;
- relative paths;
- bounded summaries;
- timestamps;
- sizes;
- hashes.

It does **not** store:

- the absolute workspace path;
- duplicate archived file contents in ledger records.

The `.archived` suffix prevents common language tooling from treating history copies as active source files.

---

## 🔐 Verified archive lifecycle

```mermaid
flowchart TB

    A["✅ Replacement write succeeded"]
    B["📁 Copy old file to history"]
    C["🔐 Compute + verify SHA-256"]
    D["📄 Write entry metadata"]
    E["🗑️ Remove old active copy"]
    F["📖 Append HISTORY.md"]
    G["🧾 Append manifest.jsonl"]

    A --> B --> C --> D --> E --> F --> G

    classDef success fill:#0b2d24,stroke:#3fb950,color:#f0f6fc,stroke-width:2px
    classDef archive fill:#332a12,stroke:#d29922,color:#f0f6fc,stroke-width:2px

    class A success
    class B,C,D,E,F,G archive
```

The ordering is intentional.

An old active file is removed **after** its archive copy is successfully verified.

---

## 📖 Deterministic history summaries

History summaries require no model call.

```mermaid
flowchart LR

    A["@summary: marker"]
    B["Markdown heading"]
    C["Early source comment"]
    D["Declaration"]
    E["Generic fallback"]

    A -->|not found| B
    B -->|not found| C
    C -->|not found| D
    D -->|not found| E

    classDef source fill:#0d2038,stroke:#58a6ff,color:#f0f6fc,stroke-width:2px
    class A,B,C,D,E source
```

The first suitable source wins.

This keeps summaries:

- deterministic;
- bounded;
- local;
- reproducible.

---

# 🚀 Install

## 1. Clone

```bash
git clone https://github.com/Zerolitter/OMP-Workspace-Governance.git
```

## 2. Link

```bash
omp plugin link /absolute/path/to/OMP-Workspace-Governance
```

## 3. Restart OMP

Restart the OMP session after linking a newly installed extension module.

---

# 🎛️ Initialize

Governance is opt-in per project.

### Safe mode

```text
/wg-init
```

Filename governance is active.

Renamed replacements must be declared through `workspace_replacement_plan`.

### Automatic version lifecycle

```text
/wg-init automatic
```

Also archives older recognized `.vN` siblings after successful replacement writes.

### Workspace-local history

```text
/wg-init automatic workspace
```

Stores history in:

```text
.workspace-history/
```

External history is recommended when scanner performance is the reason for using the extension.

Initialization creates only:

```text
<project>/.omp/workspace-governance.json
```

The extension remains generic and shared.

Each project owns its own policy.

---

# ⌨️ Commands

| Command | Purpose |
|---|---|
| `/wg-init [automatic] [workspace]` | Create opt-in project configuration without overwriting an existing file |
| `/wg-enable` | Enable the existing project configuration |
| `/wg-disable` | Disable enforcement without deleting configuration or history |
| `/wg-status` | Show active policy, archive location, and history count |
| `/wg-history [limit]` | Show recent archive IDs and short summaries |
| `/wg-restore <id> [--force]` | Restore an archived file |
| `/wg-rebuild-history` | Rebuild `HISTORY.md` from entry metadata |
| `/wg-prune --days N [--apply]` | Preview or apply archive retention |

---

# ♻️ Restore

```mermaid
flowchart TB

    A["/wg-restore archive-id"]
    A --> B{"Destination exists?"}

    B -->|No| C["Restore archived file"]
    B -->|Yes + no --force| D["Stop safely"]
    B -->|Yes + --force| E["Create verified safety archive"]

    E --> C

    classDef action fill:#0d2038,stroke:#58a6ff,color:#f0f6fc,stroke-width:2px
    classDef safe fill:#0b2d24,stroke:#3fb950,color:#f0f6fc,stroke-width:2px
    classDef stop fill:#3a151b,stroke:#f85149,color:#f0f6fc,stroke-width:2px

    class A action
    class C,E safe
    class D stop
```

View recent history:

```text
/wg-history
```

Restore:

```text
/wg-restore <archive-id>
```

Force restore:

```text
/wg-restore <archive-id> --force
```

A forced restore first creates a verified safety archive of the current destination.

---

# 🧹 Retention

Preview:

```text
/wg-prune --days 30
```

Apply:

```text
/wg-prune --days 30 --apply
```

Pruning is deliberately a dry run unless `--apply` is supplied.

---

# 🔧 Configuration

Start from:

- [`examples/workspace-governance.safe.json`](examples/workspace-governance.safe.json)
- [`examples/workspace-governance.automatic.json`](examples/workspace-governance.automatic.json)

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

### Important fields

| Field | Accepted values |
|---|---|
| `naming.mode` | `block`, `warn`, `off` |
| `versionedSiblingMode` | `nearest-older`, `all-older` |
| `externalArchiveRoot` | Absolute path or path beginning with `~/` |
| `historyFile` | Plain filename |
| `manifestFile` | Plain filename |

`historyFile` and `manifestFile` must be distinct.

---

## Version sibling strategies

```mermaid
flowchart LR

    subgraph A["nearest-older"]
        A1["worker.v1.js"]
        A2["worker.v2.js<br/>ARCHIVE"]
        A3["worker.v3.js<br/>CURRENT"]

        A2 --> A3
    end

    subgraph B["all-older"]
        B1["worker.v1.js<br/>ARCHIVE"]
        B2["worker.v2.js<br/>ARCHIVE"]
        B3["worker.v3.js<br/>ARCHIVE"]
        B4["worker.v4.js<br/>CURRENT"]

        B1 --> B4
        B2 --> B4
        B3 --> B4
    end

    classDef current fill:#0b2d24,stroke:#3fb950,color:#f0f6fc,stroke-width:2px
    classDef archive fill:#332a12,stroke:#d29922,color:#f0f6fc,stroke-width:2px
    classDef old fill:#161b22,stroke:#8b949e,color:#f0f6fc,stroke-width:2px

    class A1 old
    class A2,B1,B2,B3 archive
    class A3,B4 current
```

Use `nearest-older` when several API versions may intentionally coexist.

Use `all-older` when `.vN` represents revisions of the same active artifact.

---

# 🌐 Scanner exclusions

```mermaid
flowchart LR

    A["Workspace"] --> B["Current source"]
    A --> C[".workspace-history"]

    D["External history"] --> E["Outside workspace scan tree"]

    C --> F["Exclude with<br/>.gitignore / .ignore"]
    D --> G["Recommended"]

    classDef active fill:#0d2038,stroke:#58a6ff,color:#f0f6fc,stroke-width:2px
    classDef history fill:#332a12,stroke:#d29922,color:#f0f6fc,stroke-width:2px
    classDef recommended fill:#0b2d24,stroke:#3fb950,color:#f0f6fc,stroke-width:2px

    class A,B active
    class C,D,E,F history
    class G recommended
```

External history requires no project scanner change.

Workspace-local history lives in:

```text
.workspace-history/
```

The extension creates `.gitignore` and `.ignore` files inside that history root.

Tools that honor neither should explicitly exclude:

```text
.workspace-history/**
```

The extension also ignores common generated and vendor areas such as:

```text
.git
.omp
node_modules
vendor
dist
build
coverage
target
venv
.venv
```

---

# 🔐 Public-release privacy

This package contains no copied:

- workspace;
- project-specific paths;
- project file contents;
- prompts;
- account data;
- generated project history.

Run:

```bash
npm run release:audit
```

The release audit checks for:

- unexpected package files;
- private paths;
- secrets;
- databases;
- archives;
- disallowed content.

[Privacy statement](PRIVACY.md) · [Security policy](SECURITY.md) · [Public release audit](PUBLIC_RELEASE_AUDIT.md)

---

# 🧪 Development

```bash
npm test
npm run check
npm pack --dry-run
```

Tests use temporary synthetic workspaces only.

CI covers Node.js 20, 22, and 24 on:

- Linux;
- Windows;
- macOS.

---

# 🧩 Compatibility

Version `0.1.1` targets the OMP 18.x extension model:

```text
package omp.extensions
pi.on("tool_call")
pi.on("tool_result")
slash commands
pi.registerTool
```

---

# ⚖️ License

Licensed under the [Apache License 2.0](LICENSE).

[Questions & ideas](https://github.com/Zerolitter/OMP-Workspace-Governance/issues) · [Changelog](CHANGELOG.md)

---

## Keep the workspace current. Keep history recoverable.

**Deterministic · Opt-in · Reversible**
