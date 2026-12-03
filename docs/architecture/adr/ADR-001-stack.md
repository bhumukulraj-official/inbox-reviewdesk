# ADR-001 — Next.js full-stack seeded reply application

- **Status:** Accepted
- **Context:** ReviewDesk needs one operator UI for a seeded review list, deterministic ordering, template replies and posted marks. Google publishing is excluded.
- **Decision:** Use one maintained Next.js full-stack application with server-side domain modules and a client-approved seed fixture. Perform template substitution and ordering deterministically. Do not add a Google connector, sentiment model or auto-posting.
- **Consequences:** One deployment fits ₹28,000 and is testable without provider access. The client must approve the seed and accept that posted is an operator-confirmed external action. Live Google integration requires a new ADR, contract and scope/price review.
