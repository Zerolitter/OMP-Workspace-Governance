# Public Release Audit

Run:

```bash
npm run release:audit
npm run check
npm pack --dry-run
```

The audit is intentionally strict. It checks that the release tree contains only the declared generic files and rejects:

- unexpected directories or files;
- symlinks;
- environment/credential files;
- databases and binary archives;
- generated history directories;
- oversized release files;
- obvious private absolute home paths;
- Windows drive-letter paths embedded in text;
- common private-key and token markers.

Normal repository-only directories (`.git`, `node_modules`, and `coverage`) are excluded from the package audit. The original user-supplied sketch directory is also excluded and ignored by Git; the repository-root implementation is authoritative.

The script does not prove that prose is non-sensitive. A maintainer must still review the final archive and `npm pack --dry-run` output before publishing.

## Expected public contents

```text
.gitattributes
.gitignore
src/
skills/
tests/
scripts/
examples/
README.md
PRIVACY.md
SECURITY.md
PUBLIC_RELEASE_AUDIT.md
CHANGELOG.md
LICENSE
package.json
```

Tests and the audit script are intentionally included in the package allowlist so recipients can repeat the checks after extraction.
