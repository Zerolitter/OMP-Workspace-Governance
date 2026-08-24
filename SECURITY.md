# Security

This extension mutates local files and therefore deserves the same review as any formatter, migration tool, or build script with write access.

## Security properties

- Disabled until a project opts in.
- Once an opt-in config exists, malformed or unsupported config blocks native writes until it is repaired.
- Only ordinary filesystem paths inside the active workspace are governed.
- Existing paths and the closest existing ancestor of new paths are checked through `realpath`, preventing symlinked directories from redirecting governed writes, archives, or restores outside the workspace.
- OMP virtual devices, archive-member paths, database targets, and outside-workspace paths are ignored.
- Symlinks and non-regular files are not archived.
- The native replacement write must succeed first.
- The replacement must still exist as a regular file after the write.
- The old file is copied and SHA-256 verified before deletion.
- Metadata is committed before the old file is removed.
- Restore bytes are SHA-256 verified before activation.
- Archive IDs and stored relative paths are validated before history metadata can drive reads, restores, pruning, or deletion.
- Forced restore preserves the replaced destination in a separate verified archive.
- Candidate counts and file sizes are bounded.
- No fuzzy supersession inference is performed.

## Trust boundary

OMP extensions run in the OMP process and are not sandboxed. Install only reviewed source from a trusted location.

## Reporting

When publishing this package in a repository, use that repository's private security-reporting channel. Do not include proprietary source files, archive contents, credentials, or absolute private paths in a public report.
