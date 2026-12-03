# ADR-002 — PostgreSQL with versioned replies and posted marks

- **Status:** Accepted
- **Context:** Review ordering, reply text and posted/unposted history must be reproducible and must not be rewritten by seed/template changes.
- **Decision:** Use PostgreSQL for `Review`, `ReplyTemplate`, `ReplyDraft`, `PostedMark` and `AuditEntry`. Store seed review IDs uniquely, template versions with drafts and append-only posted/unposted marks with actor/timestamp/reason. Enforce operator scope and idempotent seed/reply versions.
- **Consequences:** Reply and posted evidence is auditable. The client must approve retention and seed ownership. Exact constraints/indexes are set after RD-01 to RD-05 close.
