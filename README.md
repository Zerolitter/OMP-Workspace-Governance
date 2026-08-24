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

<table>
<tr>
<td width="34%" valign="top">
<h2>Why this helps</h2>
<ul>
<li>Smaller active file sets for faster scans, diagnostics, language servers, and search.</li>
<li>One obvious current artifact instead of several stale candidates.</li>
<li>Cleaner filenames for prompts, reviews, commits, and logs.</li>
<li>Human-readable history plus machine-readable JSONL provenance.</li>
<li>SHA-256 verification before an old active file is removed.</li>
<li>Restoration by archive ID.</li>
<li>Dry-run retention pruning.</li>
<li>No telemetry, network requests, or external model calls for summaries.</li>
</ul>
<hr>
<h2>Safety model</h2>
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
<td width="66%" valign="top">
<h2>What it does</h2>
<pre><code>Native OMP write request
           |
           +-- New filename policy
           |      |
           |      +-- block or warn on repeated
           |          namespace and semantic tokens
           |
           +-- Native OMP write runs normally
                    |
                    +-- Failed write
                    |      |
                    |      +-- old files remain untouched
                    |
                    +-- Successful write
                           |
                           +-- copy old file to history
                           +-- verify SHA-256
                           +-- write entry metadata
                           +-- remove old active copy
                           +-- append HISTORY.md
                               and manifest.jsonl</code></pre>

<h3>Two deterministic replacement signals</h3>
<table>
<tr>
<td width="50%" valign="top">
<strong>Automatic versioned siblings</strong><br><br>
<code>worker.v2.js</code> can supersede <code>worker.v1.js</code> after a successful write.
</td>
<td width="50%" valign="top">
<strong>Explicit renamed replacement</strong><br><br>
The agent calls <code>workspace_replacement_plan</code> before writing the new path.
</td>
</tr>
</table>

> No fuzzy filename similarity. Similar names do not prove replacement intent.
</td>
</tr>
</table>

<table>
<tr>
<td width="33%" valign="top">
<h2>Filename policy</h2>
<p>The directory is treated as the namespace.</p>
<strong>Bad</strong>
<pre><code>local-service/model/
local-service-model-agent-agent-request.v1.py</code></pre>
<strong>Suggested</strong>
<pre><code>local-service/model/
agent-request.v1.py</code></pre>
<ul>
<li>Removes repeated semantic tokens.</li>
<li>Removes namespace already supplied by parent directories.</li>
<li>Prefers lowercase kebab-case for new files.</li>
<li>Preserves <code>.v2.py</code>, <code>.test.ts</code>, and <code>.schema.json</code>.</li>
<li>Exempts <code>README.md</code>, <code>package.json</code>, <code>index.ts</code>, and <code>__init__.py</code>.</li>
<li>Never renames an existing file automatically.</li>
</ul>
</td>
<td width="33%" valign="top">
<h2>Archive layout</h2>
<p>External mode keeps history outside the active scan tree.</p>
<pre><code>~/.omp/workspace-governance/
└── projects/&lt;project-id&gt;/
    ├── HISTORY.md
    ├── manifest.jsonl
    ├── entries/
    │   └── &lt;archive-id&gt;.json
    └── files/
        └── &lt;original-directory&gt;/
            └── &lt;archive-id&gt;__
                &lt;old-name&gt;.archived</code></pre>
<ul>
<li>The project ID is derived from the normalized workspace root with SHA-256.</li>
<li>The ledger stores relative paths, bounded summaries, timestamps, sizes, and hashes.</li>
<li>Absolute workspace paths and duplicate file contents do not enter ledger records.</li>
<li>The <code>.archived</code> suffix keeps history copies out of language tooling.</li>
</ul>
</td>
<td width="34%" valign="top">
<h2>Configuration</h2>
<pre><code>{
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
}</code></pre>
<ul>
<li><code>naming.mode</code>: <code>block</code>, <code>warn</code>, or <code>off</code>.</li>
<li><code>versionedSiblingMode</code>: <code>nearest-older</code> or <code>all-older</code>.</li>
<li><code>externalArchiveRoot</code> must be absolute or begin with <code>~/</code>.</li>
<li><code>historyFile</code> and <code>manifestFile</code> must be distinct plain filenames.</li>
</ul>
<p><a href="examples/workspace-governance.safe.json">Safe example</a> · <a href="examples/workspace-governance.automatic.json">Automatic example</a></p>
</td>
</tr>
</table>

<table>
<tr>
<td width="33%" valign="top">
<h2>Install and init</h2>
<ol>
<li>
<strong>Link the package</strong>
<pre><code>git clone https://github.com/Zerolitter/OMP-Workspace-Governance.git
omp plugin link /absolute/path/to/OMP-Workspace-Governance</code></pre>
</li>
<li><strong>Restart the OMP session.</strong></li>
<li>
<strong>Choose a setup mode</strong>
<table>
<tr><td><code>/wg-init</code></td><td>Safe mode. Renamed replacements must be declared.</td></tr>
<tr><td><code>/wg-init automatic</code></td><td>Also archives older <code>.vN</code> siblings.</td></tr>
<tr><td><code>/wg-init automatic workspace</code></td><td>Stores history in <code>.workspace-history</code>.</td></tr>
</table>
</li>
</ol>
<p>Creates only:</p>
<pre><code>&lt;project&gt;/.omp/workspace-governance.json</code></pre>
<p>Each project owns its own policy. External history is recommended when scanner performance is the goal.</p>
</td>
<td width="34%" valign="top">
<h2>Commands</h2>
<table>
<tr><td><code>/wg-init [automatic] [workspace]</code></td><td>Create opt-in config without overwriting an existing file.</td></tr>
<tr><td><code>/wg-enable</code></td><td>Enable existing config.</td></tr>
<tr><td><code>/wg-disable</code></td><td>Disable enforcement.</td></tr>
<tr><td><code>/wg-status</code></td><td>Show policy, archive location, and history count.</td></tr>
<tr><td><code>/wg-history [limit]</code></td><td>Show recent archive IDs and summaries.</td></tr>
<tr><td><code>/wg-restore &lt;id&gt; [--force]</code></td><td>Restore a file. Force mode first safety-archives the destination.</td></tr>
<tr><td><code>/wg-rebuild-history</code></td><td>Rebuild <code>HISTORY.md</code> from metadata.</td></tr>
<tr><td><code>/wg-prune --days N [--apply]</code></td><td>Preview or apply archive retention.</td></tr>
</table>
</td>
<td width="33%" valign="top">
<h2>Scanner exclusions</h2>
<h3>External history</h3>
<p><strong>Recommended.</strong> Stored outside the workspace, so scanner changes are unnecessary.</p>
<h3>Workspace history</h3>
<p>Stored in <code>.workspace-history</code> and excluded by default. The extension writes <code>.gitignore</code> and <code>.ignore</code> files inside the history root.</p>
<p>For tools that honor neither file, exclude:</p>
<pre><code>.workspace-history/**</code></pre>
<p>The extension also ignores common generated and vendor directories, including <code>.git</code>, <code>.omp</code>, <code>node_modules</code>, <code>vendor</code>, <code>dist</code>, <code>build</code>, <code>coverage</code>, <code>target</code>, and virtual environments.</p>
</td>
</tr>
</table>

## Declaring a renamed replacement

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

<table>
<tr>
<td width="25%" valign="top">
<h2>Public-release privacy</h2>
<p>No copied workspaces, paths, file contents, prompts, account data, or generated history.</p>
<p>The release audit enforces an allowlist and checks for private data patterns.</p>
<p><a href="PRIVACY.md">Privacy</a> · <a href="SECURITY.md">Security</a> · <a href="PUBLIC_RELEASE_AUDIT.md">Release audit</a></p>
</td>
<td width="25%" valign="top">
<h2>Development</h2>
<pre><code>npm test
npm run check
npm pack --dry-run</code></pre>
<p>Tests use temporary synthetic workspaces only.</p>
<p>CI covers Node.js 20, 22, and 24 on Linux, Windows, and macOS.</p>
</td>
<td width="25%" valign="top">
<h2>Compatibility</h2>
<p>Version <code>0.1.1</code> targets the OMP 18.x extension model:</p>
<p><code>omp.extensions</code><br><code>pi.on("tool_call")</code><br><code>pi.on("tool_result")</code><br>slash commands<br><code>pi.registerTool</code></p>
</td>
<td width="25%" valign="top">
<h2>License</h2>
<p>Apache License 2.0.</p>
<p><a href="LICENSE">Read the license</a></p>
<h2>Community</h2>
<p><a href="https://github.com/Zerolitter/OMP-Workspace-Governance/issues">Questions and ideas</a></p>
<p><a href="CHANGELOG.md">Changelog</a></p>
</td>
</tr>
</table>

> [!CAUTION]
> OMP extensions run in-process and are not sandboxed. Review filesystem extensions before installing them.

<div align="center">

**Deterministic. Opt-in. Reversible.**

<img width="100%" alt="Dark emerald, cobalt, and navy wave pattern" src="https://capsule-render.vercel.app/api?type=waving&height=90&section=footer&color=0:0D7A5F,45:123866,100:0B1220">

</div>
