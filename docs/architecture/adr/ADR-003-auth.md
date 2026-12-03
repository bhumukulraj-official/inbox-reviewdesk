# ADR-003 — Single-operator authorization

- **Status:** Accepted
- **Context:** The seeded pilot has one operator and no public review submission, client portal or live platform account.
- **Decision:** Use one maintained operator authentication mechanism with secure sessions and operator-scoped authorization. Worker may order/fill but cannot mark posted or change templates. Every review, template, draft and posted-mark query checks operator ownership; anonymous access is denied.
- **Consequences:** No public reply or multi-user access is built. The client must own offboarding. Multi-location or client-facing access needs a new ADR and price.
