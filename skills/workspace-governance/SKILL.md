---
name: workspace-governance
description: >
  Operate OMP Workspace Governance safely when creating, naming, replacing,
  archiving, restoring, or pruning files. Use whenever a project contains
  .omp/workspace-governance.json, the workspace_replacement_plan tool is
  available, or the user mentions concise filenames, superseded files,
  versioned siblings, workspace history, archive IDs, scanner exclusions,
  /wg-init, /wg-history, /wg-restore, or /wg-prune.
---

# Workspace Governance

Use the extension to keep one obvious active artifact without losing verified history. Preserve replacement intent explicitly: similar filenames alone never prove that one file supersedes another.

## Classify the operation first

Before writing, classify the requested change:

| Operation | Required behavior |
|---|---|
| Edit an existing file in place | Use the normal edit flow. No replacement plan is needed. |
| Create a genuinely new file | Apply the filename policy, then use OMP's native write tool. |
| Replace a versioned sibling | Use the native write tool. Automatic archival occurs only when project configuration enables it. |
| Replace a differently named file | Register `workspace_replacement_plan` before the native write. |
| Restore or prune history | Use the extension commands. Never manipulate the archive tree directly. |

If `.omp/workspace-governance.json` is absent, do not assume the project opted in. Suggest `/wg-init` only when governance setup is part of the request.

## Name new files concisely

Treat parent directories as the namespace. The filename should identify the artifact, not repeat its path.

```text
Avoid
local-service/model/local-service-model-agent-agent-request.v1.py

Prefer
local-service/model/agent-request.v1.py
```

Apply these rules to new files:

- Remove repeated semantic tokens.
- Remove namespace already expressed by parent directories.
- Prefer lowercase kebab-case unless the ecosystem has a stronger convention.
- Preserve compound and version suffixes such as `.v2.py`, `.test.ts`, and `.schema.json`.
- Keep conventional names such as `README.md`, `package.json`, `index.ts`, and `__init__.py`.
- Do not rename an existing file merely to satisfy the naming policy.

When governance blocks a name, use its concise suggestion or choose an equally concise path that preserves the requested file type and role.

## Replace a renamed file

For a replacement whose new path is not a recognized versioned sibling, call `workspace_replacement_plan` before writing:

```json
{
  "replacement": "src/model-selector.js",
  "supersedes": ["src/legacy-selector.js"],
  "summary": "Previous selector implementation."
}
```

Then write `src/model-selector.js` through OMP's native `write` tool.

Respect these invariants:

1. `replacement` is the path that the next native write will create.
2. Every `supersedes` entry identifies an existing active file that the replacement truly supersedes.
3. A basename resolves beside the replacement. A path containing `/` or `\` resolves from the workspace root.
4. Paths outside the workspace are invalid.
5. The plan expires after the configured TTL.
6. Creating a plan moves nothing. Archival starts only after the matching native write succeeds.
7. Do not manually delete a superseded file before or after the write. The verified lifecycle owns that transition.

Use a bounded summary that describes the old artifact, not the new implementation or the whole task.

## Replace a versioned sibling

A write such as `worker.v2.js` may supersede `worker.v1.js` when all of these are true:

- lifecycle governance is enabled;
- `autoArchiveVersionedSiblings` is enabled;
- the files are recognized versioned siblings;
- the new version is higher;
- the native write succeeds.

`nearest-older` archives only the highest lower version. `all-older` archives all lower versions up to `maxCandidatesPerWrite`.

Do not assume versioned files should collapse when several API versions intentionally coexist. In that case, recommend `nearest-older` or explicit replacement intent.

## Understand the verified lifecycle

After a successful matching write, the extension performs the lifecycle in order:

1. Copy the old active file to history.
2. Compute and verify SHA-256.
3. Write per-entry metadata.
4. Remove the old active copy.
5. Append `HISTORY.md` and `manifest.jsonl`.

A failed native write leaves old files untouched. Oversized, excluded, missing, symlinked, non-regular, or containment-unsafe candidates are preserved rather than forced through archival.

External history is the recommended default because it stays outside the active scanner tree. Workspace history uses `.workspace-history` and should remain excluded from diagnostics and indexing.

## Operate history through commands

| Command | Use |
|---|---|
| `/wg-status` | Inspect the active policy, archive location, and history count. |
| `/wg-history [limit]` | Find recent archive IDs and bounded summaries. |
| `/wg-restore <id>` | Restore an archive entry when the destination is free. |
| `/wg-restore <id> --force` | Safety-archive the current destination, then restore. |
| `/wg-rebuild-history` | Rebuild `HISTORY.md` from entry metadata. |
| `/wg-prune --days N` | Preview retention changes. |
| `/wg-prune --days N --apply` | Apply the reviewed retention plan. |

Never edit `manifest.jsonl`, entry metadata, hashes, archive filenames, or archived contents by hand. A mismatch is evidence to stop and report, not something to repair silently.

## Report the outcome

After a governed write, state only observed results:

- the active path written;
- whether filename governance warned or blocked;
- which superseded paths were archived, if any;
- the archive ID when the tool result provides one;
- any candidate intentionally preserved and the reported reason.

Do not claim archival from the plan alone. The native write result and lifecycle result are the evidence.

## Verification checklist

- The replacement path is inside the workspace.
- The filename does not repeat its directory namespace.
- Renamed replacement intent was registered before writing.
- A failed write did not remove the old file.
- A successful archival reports hash verification before removal.
- Restore and prune operations use extension commands.
- Scanner exclusions still cover workspace-local history.
