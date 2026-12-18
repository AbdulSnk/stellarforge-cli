---
'@diginodes/stellarforge-cli': patch
---

Harden Full Stack backend route lookup against prototype-inherited property names (SW-256):

- The generated `full-stack` backend now keeps its route table on a null prototype and dispatches only explicitly registered own routes, so inherited `Object.prototype` names such as `/constructor` and `/toString` fall through to the documented 404 instead of being treated as routes.
- Malformed request targets, including an invalid `Host` header, now return a deterministic `400` response instead of an unhandled promise rejection.
- The supported `options.routes` extension behavior is preserved, and regression tests cover inherited property names, explicitly registered prototype-named routes, and malformed request targets.
