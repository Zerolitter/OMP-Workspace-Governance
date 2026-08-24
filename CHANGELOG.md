# Changelog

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
