# Privacy

OMP Workspace Governance is local-only.

## Data it reads

When enabled for a project, it may read:

- `.omp/workspace-governance.json`;
- filenames and immediate directory entries needed for deterministic version matching;
- the first 64 KiB of a confirmed superseded file to create a short deterministic summary;
- complete bytes of a confirmed superseded file to copy and verify its SHA-256;
- its own archive metadata when listing, restoring, rebuilding, or pruning history.

## Data it writes

It writes:

- the project-owned config created by `/wg-init`;
- archived file bytes;
- bounded entry metadata;
- `manifest.jsonl`;
- `HISTORY.md`;
- optional ignore files when workspace-local history is used.

## Data it does not send

The extension performs no network requests, telemetry, analytics, uploads, or external model calls.

## Ledger minimization

The ledger does not contain:

- the absolute workspace path;
- full source contents;
- prompts or conversations;
- account identifiers;
- model credentials;
- environment variables.

It contains a derived project ID, relative paths, short summaries, timestamps, file sizes, reason codes, and SHA-256 hashes.

## Public package boundary

The distributed package is built from a strict file allowlist. It contains generic implementation code, synthetic tests, examples, and documentation only. It does not bundle the publisher's workspaces or history directories.
