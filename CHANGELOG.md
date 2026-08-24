# Changelog

## Unreleased

- Bundle a project-aware `workspace-governance` agent skill with the extension package.

## 0.1.1 — 2026-08-24

- Isolate pending writes, replacement plans, project locks, and config-error tracking per extension registration.
- Reset recovered config errors and cap remembered invalid-project diagnostics.
- Report missing archive candidates accurately without weakening realpath containment checks.
- Enforce a strict 250-case cross-format acceptance matrix and source coverage thresholds.
- Add command, archive failure, restore tamper, pruning, concurrency, property, and Windows path tests.
- Run package checks across Node 20, 22, and 24 on Windows, Linux, and macOS in CI.
- Change the project license from MIT to Apache License 2.0.
- Use native test discovery so the coverage suite runs on Node 20.

## 0.1.0 — 2026-08-24

Initial public source release.

- Opt-in project configuration.
- Repeated-token and parent-namespace filename policy.
- Native-write pre/post interception without replacing OMP's write tool.
- Deterministic versioned-sibling archival.
- Explicit staged plans for renamed replacements.
- External history by default.
- SHA-256 copy verification and bounded deterministic summaries.
- Human-readable `HISTORY.md`, JSONL manifest, and per-entry metadata.
- History listing, restoration, rebuild, and dry-run pruning commands.
- Pre-restore safety archives for forced restores.
- Public-release privacy audit and synthetic tests.
- Invalid opt-in configs fail closed for native writes.
- Realpath containment checks prevent symlinked workspace escapes.
- Archive IDs and metadata paths are validated before restore or pruning.
- Maximum filename length is enforced even when the original name is otherwise normalized.
- Repository-local audit support keeps the supplied sketch non-authoritative and untracked.
