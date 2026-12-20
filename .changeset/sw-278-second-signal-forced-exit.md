---
'@diginodes/stellarforge-cli': patch
---

Preserve the documented second-interrupt forced exit even when a command registers its own process-level signal listeners (SW-278). The CLI signal handler now removes every SIGINT/SIGTERM listener before re-raising the signal, so a second interrupt is always terminated by the default operating-system action instead of being intercepted by a leftover command-local listener or a `dev`/`test`/`deploy` supervisor listener. A completed command no longer leaves any signal listener installed, and new child-process integration tests deliver real second signals to `new`, `dev`, `test`, and `deploy`.
