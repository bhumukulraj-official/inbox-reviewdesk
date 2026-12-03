# Cost — ReviewDesk

Provisional budget for build. No quote has been issued to a client, and no payment has been recorded.

- Pilot label: bounded pilot MVP
- Total: ₹28,000
- Total in paise for payment APIs: 2800000
- Tax: unconfirmed. Treat the figure as the development amount only.
- Client pays hosting, domains, AI usage, storage, SMS/WhatsApp, telephony, API subscriptions and payment transaction fees directly.

## Line items
Quote line items on the studio API use rupees.

| Work package | Rupees | Paise |
|---|---:|---:|
| Brief, prototype and provider feasibility | ₹5,600 | 560000 |
| Implement the approved pilot workflow | ₹15,400 | 1540000 |
| Acceptance tests and defect corrections | ₹4,200 | 420000 |
| Deployment instructions and handover | ₹2,800 | 280000 |
| **Total** | **₹28,000** | **2800000** |

## Payment schedule
- Advance, on accepted quote: ₹14,000 (1400000 paise)
- Final, on the agreed review gate: ₹14,000 (1400000 paise)
- Payments are separate from the M1–M3 delivery gates.

## Left out of this price
Multi-location scheduling, reputation guarantees, auto-posting without review. Also excluded: native mobile apps, enterprise multi-tenancy unless explicitly scoped, data migration, 24/7 support, custom hardware, penetration-test certification and full legal/tax compliance certification.

## Still open before a quote is sent

| Item | Owner | Status | Due gate / build impact |
|---|---|---|---|
| RD-01 star-rating template variables/empty behavior/versions | Client operator | Open — blocker | M1; blocks replies |
| RD-02 seed source/fixture ownership/labelling | Client operator | Open — blocker | M1; blocks seed |
| RD-03 unanswered-first ordering/ties/filters/answered definition | Client operator | Open — blocker | M1; blocks queue |
| RD-05 reply edit/version limits/retention/fixtures/acceptance signatory | Client owner | Open — blocker | M2/M3; blocks acceptance |
| RD-04 posted/unposted semantics, external reference and confirmation/audit | Client operator | Resolved for this pilot, client sign-off required | Operator confirms external action; no Google publish |
| RD-06 tax inclusive/exclusive, revisions, contract signature, quote validity, warranty, support, cancellation and IP | Studio lead + Client owner | Open — commercial gate | Blocks quote/contract |
