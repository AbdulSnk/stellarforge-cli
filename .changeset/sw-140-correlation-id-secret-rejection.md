---
'@diginodes/stellarforge-cli': patch
---

Reject secret-like correlation IDs and replace with server-generated UUIDs (SW-140):
- Implement stricter `isSafeCorrelationId()` validation that rejects known secret patterns including bearer tokens, API keys, OAuth flows, AWS credentials, GitHub tokens, Slack tokens, and Stellar StrKeys.
- Reject values with high entropy (more than 50% non-alphanumeric characters) to catch random-looking tokens.
- Ensure rejected incoming IDs are never reflected in response headers or included in structured logs.
- Verify same safe correlation ID is consistently used in both response headers and logs.
- Add comprehensive test coverage for secret-like identifiers and ordinary trace IDs.

