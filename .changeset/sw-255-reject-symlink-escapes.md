---
'@diginodes/stellarforge-cli': patch
---

Reject symlink escapes in generated Full Stack static asset serving (SW-255):

- The generated backend rejects symlinked static roots and asset entries, validates canonical paths, and reads assets from verified file descriptors.
- Regression tests cover regular GET/HEAD assets, file and directory symlinks, dangling links, symlinked roots, and replacement before open.
