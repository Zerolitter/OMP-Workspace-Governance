<div align="center">

<table>
<tr>
<td width="16%" align="center" valign="middle">
<h1>🛡️</h1>
<p><strong>POLICY<br>PROVENANCE<br>RECOVERY</strong></p>
</td>
<td width="58%" align="left" valign="middle">
<h1>OMP Workspace Governance</h1>
<p><strong>Keep the workspace current. Keep history recoverable.</strong></p>
<p>Deterministic filename policy and verified replacement history for AI-authored workspaces.</p>
</td>
<td width="26%" align="center" valign="middle">
<h3>📝 → 🗄️ → ♻️</h3>
<p><strong>WRITE · VERIFY · RESTORE</strong></p>
<p><code>OPT-IN</code> · <code>LOCAL</code></p>
</td>
</tr>
</table>

<p>
<a href="https://omp.sh/"><img src="https://img.shields.io/badge/OMP-18.x-123866" alt="OMP 18.x"></a>&nbsp;
<a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node.js-20%2B-0D7A5F?logo=node.js&amp;logoColor=white" alt="Node.js 20+"></a>&nbsp;
<a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache%202.0-2563A8.svg" alt="Apache 2.0 license"></a>&nbsp;
<a href="https://github.com/Zerolitter/OMP-Workspace-Governance/actions/workflows/ci.yml"><img src="https://github.com/Zerolitter/OMP-Workspace-Governance/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
</p>

</div>

> [!IMPORTANT]
> The extension contains no project files and makes no network or external model calls.<br>
> It ships generic source, synthetic tests, example configuration, and documentation only.

---

## 🧠 Bundled agent skill

Linking the extension also exposes the [`workspace-governance`](skills/workspace-governance/SKILL.md) skill.

OMP loads it on demand when an agent works with governed filenames, replacement plans, archive IDs, restores, pruning, or scanner exclusions.

| Discovery | Usage |
|---|---|
| Automatic when the skill description matches the task | Ask naturally about naming, replacing, archiving, or restoring files |
| Explicit through OMP's skill command | `/skill:workspace-governance` |

The skill teaches the operational workflow, including when to call `workspace_replacement_plan`, why superseded files must not be deleted manually, and which tool results prove that verified archival completed.

<table>
<tr>
<td width="50%" valign="top">
<h2>🔵 Why this helps</h2>
<ul>
<li>🔵 Smaller active file sets for faster scans, diagnostics, language servers, and search.</li>
<li>🔵 One obvious current artifact instead of several stale candidates.</li>
<li>🔵 Cleaner filenames for prompts, reviews, commits, and logs.</li>
<li>🔵 Human-readable history plus machine-readable JSONL provenance.</li>
<li>🔵 SHA-256 verification before an old active file is removed.</li>
<li>🔵 Restoration by archive ID and dry-run retention pruning.</li>
<li>🔵 No telemetry, network requests, or external model calls for summaries.</li>
</ul>
</td>
<td width="50%" valign="top">
<h2>🟢 Safety model</h2>
<ul>
<li>🟢 Disabled until a project creates <code>.omp/workspace-governance.json</code>.</li>
<li>🟢 Uses <code>tool_call</code> and <code>tool_result</code> hooks around OMP's native <code>write</code>.</li>
<li>🟢 Old files move only after confirmed write success and SHA-256 verification.</li>
<li>🟢 Containment checks reject symlinked path escapes.</li>
<li>🟢 Oversized, excluded, missing, symlinked, and non-regular files are preserved.</li>
<li>🟢 Pruning defaults to a dry run.</li>
<li>🟢 Forced restore first creates a verified safety archive.</li>
</ul>
</td>
</tr>
</table>

---

# ⚙️ What it does

The extension keeps OMP's native write path in control.

Governance adds policy **around** that write and only archives an old file when replacement intent is deterministic.

```mermaid
flowchart LR

    A["① REQUEST<br/><br/>📝 Native OMP<br/>write request"]

    subgraph P["② NAMING POLICY"]
        direction TB
        B["🛡️ New filename policy<br/><br/>Block or warn on<br/>repeated namespace<br/>and semantic tokens"]
        C["✏️ Native OMP write<br/>runs normally"]
    end

    subgraph R["③ NATIVE WRITE RESULT"]
        direction TB
        D{"Native write<br/>result"}
        E["❌ Failed write"]
        F["🔒 Old files remain<br/>untouched"]
        G["✅ Successful write"]
    end

    subgraph S["④ CONFIRMED REPLACEMENT"]
        direction TB
        H{"Confirmed<br/>replacement<br/>signal?"}
    end

    subgraph C2["⑤ AFTER SUCCESS"]
        direction TB
        I["🔁 Automatic versioned sibling<br/><br/>worker.v2.js<br/>supersedes<br/>worker.v1.js"]
        J["📋 Explicit renamed replacement<br/><br/>workspace_replacement_plan"]
    end

    subgraph AR["⑥ ARCHIVE & HISTORY"]
        direction TB
        K["📁 Copy old file to history<br/><br/>↓<br/><br/>🔐 Verify SHA-256<br/><br/>↓<br/><br/>📄 Write entry metadata<br/><br/>↓<br/><br/>🗑️ Remove old active copy<br/><br/>↓<br/><br/>📖 Append HISTORY.md<br/>+ manifest.jsonl"]
    end

    A --> B
    B --> C
    C --> D

    D -- failed --> E
    E --> F

    D -- success --> G
    G --> H

    H -- versioned sibling --> I
    H -- declared rename --> J

    I --> K
    J --> K

    classDef request fill:#0d2038,stroke:#58a6ff,color:#f0f6fc,stroke-width:2px;
    classDef policy fill:#102440,stroke:#58a6ff,color:#f0f6fc,stroke-width:2px;
    classDef write fill:#0b2d24,stroke:#3fb950,color:#f0f6fc,stroke-width:2px;
    classDef fail fill:#3a151b,stroke:#f85149,color:#f0f6fc,stroke-width:2px;
    classDef neutral fill:#161b22,stroke:#8b949e,color:#f0f6fc,stroke-width:2px;
    classDef signal fill:#251a38,stroke:#a371f7,color:#f0f6fc,stroke-width:2px;
    classDef archive fill:#33280d,stroke:#d29922,color:#f0f6fc,stroke-width:2px;

    class A request;
    class B policy;
    class C,D,G write;
    class E fail;
    class F neutral;
    class H,I,J signal;
    class K archive;

    style P fill:#0d1117,stroke:#234e7c,stroke-width:1px
    style R fill:#0d1117,stroke:#236b48,stroke-width:1px
    style S fill:#0d1117,stroke:#64428f,stroke-width:1px
    style C2 fill:#0d1117,stroke:#64428f,stroke-width:1px
    style AR fill:#0d1117,stroke:#8a6819,stroke-width:1px
```

> [!NOTE]
> Similar filenames do not prove that one file replaces another.
> Governance acts only on a versioned sibling rule or an explicit `workspace_replacement_plan`.

---

# 🏷️ Filename policy

The directory is treated as the namespace.

<table>
<tr>
<td width="50%" valign="top">
<h3>🔴 Avoid</h3>
<pre><code>local-service/
└── model/
    └── local-service-model-agent-agent-request.v1.py</code></pre>
<p>The path already provides:</p>
<pre><code>local-service/model/</code></pre>
<p>Repeating that namespace in the filename adds noise.</p>
</td>
<td width="50%" valign="top">
<h3>🟢 Prefer</h3>
<pre><code>local-service/
└── model/
    └── agent-request.v1.py</code></pre>
<p>The directory provides context.</p>
<p>The filename identifies the artifact.</p>
</td>
</tr>
</table>

The policy:

- removes repeated semantic tokens;
- removes namespace already supplied by parent directories;
- prefers lowercase kebab-case for new files;
- preserves version and compound suffixes such as `.v2.py`, `.test.ts`, and `.schema.json`;
- exempts conventional names such as `README.md`, `package.json`, `index.ts`, and `__init__.py`;
- never renames an existing file automatically.

Set:

```json
{
  "naming": {
    "mode": "block"
  }
}
```

`naming.mode` accepts:

| Mode | Behavior |
|---|---|
| `block` | Reject a governed filename when policy fails |
| `warn` | Report the problem but allow the write |
| `off` | Disable filename enforcement |

---

# 🔁 Superseded-file lifecycle

Workspace Governance deliberately avoids fuzzy replacement guessing.

There are only two deterministic replacement signals.

<table>
<tr>
<td width="50%" valign="top">
<h3>🟣 Automatic versioned sibling</h3>
<pre><code>worker.v1.js
     ↓
worker.v2.js</code></pre>
<p>When automatic version lifecycle is enabled, a higher <code>.vN</code> sibling may supersede an older version.</p>
<p>The new write must succeed before archival begins.</p>
</td>
<td width="50%" valign="top">
<h3>🟣 Explicit renamed replacement</h3>
<p>For files whose relationship cannot be proven from version structure:</p>
<pre><code>legacy-selector.js
        ↓
model-selector.js</code></pre>
<p>the agent declares the relationship with:</p>
<p><code>workspace_replacement_plan</code></p>
<p>before writing the replacement.</p>
</td>
</tr>
</table>

> [!WARNING]
> `model-selector.js` looking similar to `legacy-model-selector.js` is not evidence that one replaces the other.
>
> Similarity alone never authorizes archival.

---

# 📋 Declaring a renamed replacement

Call `workspace_replacement_plan`:

```json
{
  "replacement": "src/model-selector.js",
  "supersedes": [
    "src/legacy-selector.js"
  ],
  "summary": "Previous selector implementation."
}
```

Then use OMP's normal `write` tool for:

```text
src/model-selector.js
```

The plan itself moves nothing.

```text
replacement plan
       │
       ├── records intent
       │
       └── does not modify files
                │
                ▼
          native OMP write
                │
        ┌───────┴────────┐
        │                │
      failed           success
        │                │
        ▼                ▼
 old file stays    verified lifecycle
```

The plan expires after the configured TTL.

### Path resolution

A basename:

```text
legacy-selector.js
```

resolves beside the replacement.

A path containing `/` or `\`:

```text
src/legacy-selector.js
```

resolves from the workspace root.

Paths outside the workspace are rejected.

---

# 🗄️ Archive and provenance

External history is the recommended default.

```text
~/.omp/
└── workspace-governance/
    └── projects/
        └── <project-id>/
            ├── HISTORY.md
            ├── manifest.jsonl
            │
            ├── entries/
            │   └── <archive-id>.json
            └── files/
                └── <original-relative-directory>/
                    └── <archive-id>__<old-name>.archived
```

<table>
<tr>
<td width="50%" valign="top">
<h3>Active workspace</h3>
<pre><code>project/
├── src/
│   └── worker.v3.js
├── tests/
└── package.json</code></pre>
<p>Only current source remains active.</p>
<p>Agents, diagnostics, indexers, and language servers see the current workspace.</p>
</td>
<td width="50%" valign="top">
<h3>External history</h3>
<pre><code>~/.omp/workspace-governance/
└── projects/&lt;id&gt;/
    └── files/
        ├── ...worker.v1.js.archived
        └── ...worker.v2.js.archived</code></pre>
<p>Older revisions remain recoverable without staying inside the active scan tree.</p>
</td>
</tr>
</table>

The project ID is derived from the normalized workspace root using SHA-256.

The ledger stores:

- project identifier;
- relative paths;
- bounded summaries;
- timestamps;
- file sizes;
- hashes.

It does not store the absolute workspace path or duplicate archived file contents inside ledger records.

The `.archived` suffix prevents common language tooling from treating historical copies as active `.ts`, `.py`, `.java`, `.js`, and similar source files.

---

# 🔐 Verified archival

A superseded file is not deleted first.

The lifecycle is:

```text
successful replacement write
            │
            ▼
┌──────────────────────────┐
│ Copy old file to history │
└────────────┬─────────────┘
             ▼
┌──────────────────────────┐
│ Compute SHA-256           │
└────────────┬─────────────┘
             ▼
┌──────────────────────────┐
│ Verify archive copy      │
└────────────┬─────────────┘
             ▼
┌──────────────────────────┐
│ Write entry metadata     │
└────────────┬─────────────┘
             ▼
┌──────────────────────────┐
│ Remove old active copy   │
└────────────┬─────────────┘
             ▼
┌──────────────────────────┐
│ Append HISTORY.md        │
│ + manifest.jsonl         │
└──────────────────────────┘
```

If verification cannot complete, the old active file is preserved.

---

# 📖 Deterministic summaries

No external model is used to summarize archived files.

The extension checks:

```text
@summary: marker
       ↓
Markdown heading
       ↓
early source comment
       ↓
declaration
       ↓
generic fallback
```

This makes history summaries:

- deterministic;
- bounded;
- local;
- reproducible.

---

# 🚀 Install

## 1 · Clone

```bash
git clone https://github.com/Zerolitter/OMP-Workspace-Governance.git
```

## 2 · Link

```bash
omp plugin link /absolute/path/to/OMP-Workspace-Governance
```

## 3 · Restart OMP

Restart the OMP session after linking a newly installed extension module.

---

# 🎛️ Initialize

Governance is opt-in per project.

<table>
<tr>
<td width="33%" valign="top">
<h3>Safe</h3>
<pre><code>/wg-init</code></pre>
<p>Filename governance is active.</p>
<p>Renamed replacements must be explicitly declared.</p>
<p><strong>Best for:</strong> maximum control.</p>
</td>
<td width="33%" valign="top">
<h3>Automatic</h3>
<pre><code>/wg-init automatic</code></pre>
<p>Also archives older <code>.vN</code> siblings after successful replacement writes.</p>
<p><strong>Best for:</strong> versioned working files.</p>
</td>
<td width="33%" valign="top">
<h3>Workspace history</h3>
<pre><code>/wg-init automatic workspace</code></pre>
<p>Stores history inside:</p>
<pre><code>.workspace-history/</code></pre>
<p><strong>Best for:</strong> projects that want history stored locally.</p>
</td>
</tr>
</table>

Initialization creates only:

```text
<project>/
└── .omp/
    └── workspace-governance.json
```

The package remains generic and shared.

Each project owns its own policy.

---

# ⌨️ Commands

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

---

# ♻️ Restore

View recent history:

```text
/wg-history
```

Restore an archive:

```text
/wg-restore <archive-id>
```

If the current destination already exists:

```text
/wg-restore <archive-id> --force
```

Forced restore first creates a verified safety archive of the current destination.

```text
current destination
        │
        ▼
verified safety archive
        │
        ▼
requested archive restored
```

---

# 🧹 Retention

Preview pruning:

```text
/wg-prune --days 30
```

Nothing is removed.

Apply the reviewed pruning plan:

```text
/wg-prune --days 30 --apply
```

Pruning is deliberately dry-run by default.

---

# 🔧 Configuration

Start from:

- [`examples/workspace-governance.safe.json`](examples/workspace-governance.safe.json)
- [`examples/workspace-governance.automatic.json`](examples/workspace-governance.automatic.json)

Example:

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
| `externalArchiveRoot` | Absolute path or path beginning with `~/` |
| `historyFile` | Plain filename |
| `manifestFile` | Plain filename |

`historyFile` and `manifestFile` must be distinct.

---

# 🔢 Version sibling strategies

<table>
<tr>
<td width="50%" valign="top">
<h3><code>nearest-older</code></h3>
<pre><code>worker.v1.js
worker.v2.js   ← archive
worker.v3.js   ← new</code></pre>
<p>Only the highest lower version is archived.</p>
<p>Use when several historical or API versions may intentionally coexist.</p>
</td>
<td width="50%" valign="top">
<h3><code>all-older</code></h3>
<pre><code>worker.v1.js   ┐
worker.v2.js   ├── archive
worker.v3.js   ┘
worker.v4.js   ← new</code></pre>
<p>All lower versions are archived, bounded by <code>maxCandidatesPerWrite</code>.</p>
<p>Use when <code>.vN</code> represents revisions of the same active artifact.</p>
</td>
</tr>
</table>

---

# 🌐 Scanner exclusions

<table>
<tr>
<td width="50%" valign="top">
<h3>🟢 External history</h3>
<p><strong>Recommended.</strong></p>
<p>History stays completely outside the project.</p>
<p>No project scanner changes are required.</p>
</td>
<td width="50%" valign="top">
<h3>🟡 Workspace history</h3>
<p>Stored in:</p>
<pre><code>.workspace-history/</code></pre>
<p>The extension places <code>.gitignore</code> and <code>.ignore</code> files inside the history root.</p>
</td>
</tr>
</table>

For diagnostic tools that honor neither exclusion mechanism:

```text
.workspace-history/**
```

The extension also ignores common generated and vendor areas such as:

```text
.git/
.omp/
node_modules/
vendor/
dist/
build/
coverage/
target/
venv/
.venv/
```

---

# 🔐 Privacy and public-release controls

The public package contains no copied:

- workspace;
- project-specific path;
- project file content;
- prompt;
- account data;
- generated project history.

Run:

```bash
npm run release:audit
```

The release audit checks an allowlist and searches for common:

- private paths;
- secrets;
- database files;
- archives;
- unexpected package contents.

[Privacy statement](PRIVACY.md) · [Security policy](SECURITY.md) · [Public release audit](PUBLIC_RELEASE_AUDIT.md)

---

# 🧪 Development

```bash
npm test
npm run check
npm pack --dry-run
```

Tests use temporary synthetic workspaces only.

CI covers:

| Runtime | Platforms |
|---|---|
| Node.js 20 | Linux · Windows · macOS |
| Node.js 22 | Linux · Windows · macOS |
| Node.js 24 | Linux · Windows · macOS |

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

# ⚖️ License and community

Licensed under the [Apache License 2.0](LICENSE).

[Questions and ideas](https://github.com/Zerolitter/OMP-Workspace-Governance/issues) · [Changelog](CHANGELOG.md)

> [!CAUTION]
> OMP extensions run in-process and are not sandboxed.
> Review filesystem extensions before installing them.

---

<div align="center">

### Keep the workspace current. Keep history recoverable.

**Deterministic · Opt-in · Reversible**

</div>
