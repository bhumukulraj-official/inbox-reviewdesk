# Testing and acceptance — ReviewDesk

Status: **cases defined; execution not yet recorded**. Use the approved synthetic review/template fixtures. Every case needs fixture, environment, result, timestamp, reviewer and sanitized evidence.

## Feature acceptance cases

| ID | Feature | Pass case | Fail case |
|---|---|---|---|
| RD-F1-P / RD-F1-F | Seeded reviews | **Pass:** the approved fixture loads one location's reviews once with source label and stable IDs. | **Fail:** invalid fixture leaves the prior list unchanged; worker/anonymous cannot replace the seed or read another operator's reviews; no live Google claim appears. |
| RD-F2-P / RD-F2-F | Unanswered-first order | **Pass:** reviews appear in the approved unanswered-first order with deterministic ties and correct answered status. | **Fail:** invalid status/order input leaves the prior ordering unchanged; worker cannot mark answered/posted; anonymous/cross-operator access is denied; seed replay does not duplicate. |
| RD-F3-P / RD-F3-F | Rating template/edit | **Pass:** the correct rating template fills approved variables and the operator saves the exact edited reply with version. | **Fail:** missing template/variable creates no partial draft; no sentiment/claim generation occurs; worker cannot change templates/save edits; cross-operator drafts are denied. |
| RD-F4-P / RD-F4-F | Posted confirmation | **Pass:** the operator confirms posted with actor/timestamp/optional external reference and can reverse with reason/audit. | **Fail:** stale reply/status leaves the prior mark unchanged; worker/anonymous cannot mark; no Google/API request occurs; cross-operator history is denied. |

## Ordering, template and posted-state checks

- Verify every transition in `PILOT_SPEC.md` §"State and action rules", including unpost, re-seed and reply edits.
- Test all star ratings, missing/empty variables, equal timestamps/ratings and the approved tie rule.
- Re-seed the same review/list version and confirm no duplicate reviews; a new seed version preserves prior reply/posted evidence.
- Confirm posted means operator-confirmed external action and no network request to Google occurs.

## Security and operational checks

- Anonymous/cross-operator users cannot read reviews, templates, drafts or posted history; worker cannot mark posted.
- Review/reply data is absent from logs/public URLs; seed labelling and retention are verified.
- Staging smoke, backup restore and one representative seed/order/template/reply/posted verification are recorded before M3.

## Release gate / evidence register

No unresolved critical/high security, cross-operator access, misleading-publication or audit-loss defect is accepted. The operator approves F1–F4, seed/template/ordering/posted rules and exclusions. All current results are **NOT RUN**.

| Evidence item | Required record |
|---|---|
| Test execution | Test ID, fixture ID, environment, result, timestamp and reviewer |
| Ordering/template evidence | Review/seed version, order/tie result and expected vs actual reply |
| Posted evidence | Confirmation, actor/timestamp/reference and reversal/audit |
| Handover | Accepted limitations, retention owner and client signatory |
