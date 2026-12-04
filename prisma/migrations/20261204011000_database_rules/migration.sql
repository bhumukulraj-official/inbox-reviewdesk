-- Database rules (prompt 14; G5, G7, ADR-002, ADR-004; 02-STANDARDS.md §S6).
-- Rollback note: a reviewed manual rollback would drop the two triggers, the
-- function, the two CHECK constraints and the partial unique index created
-- here. Per docs/operations/DEPLOYMENT.md, schema rollback may require a
-- forward fix or a restore; no automatic down migration is promised.

-- G5: rating is an integer between 1 and 5.
ALTER TABLE "review"
  ADD CONSTRAINT "review_rating_range_check" CHECK ("rating" BETWEEN 1 AND 5);

-- G7/RD-01: one approved template per business and rating. Retired versions
-- keep their history; templates change only through the approved fixture.
CREATE UNIQUE INDEX "reply_template_one_approved_per_business_rating"
  ON "reply_template" ("businessId", "rating")
  WHERE "status" = 'approved';

-- ADR-004: an unposted mark must carry a non-empty reason.
ALTER TABLE "posted_mark"
  ADD CONSTRAINT "posted_mark_unposted_requires_reason_check"
  CHECK ("status" <> 'unposted' OR (NULLIF(BTRIM("reason"), '') IS NOT NULL));

-- ADR-002/ADR-004: posted marks and audit entries are append-only evidence.
-- UPDATE and DELETE are rejected at the database. The retention purge
-- (prompt 39, G11) uses a separately reviewed anonymising path, not DELETE.
CREATE FUNCTION "reviewdesk_reject_row_mutation" () RETURNS trigger
  LANGUAGE plpgsql AS $$
  BEGIN
    RAISE EXCEPTION 'reviewdesk: % is append-only; % rejected', TG_TABLE_NAME, TG_OP
      USING ERRCODE = 'insufficient_privilege';
  END;
  $$;

CREATE TRIGGER "posted_mark_no_update" BEFORE UPDATE ON "posted_mark"
  FOR EACH ROW EXECUTE FUNCTION "reviewdesk_reject_row_mutation"();
CREATE TRIGGER "posted_mark_no_delete" BEFORE DELETE ON "posted_mark"
  FOR EACH ROW EXECUTE FUNCTION "reviewdesk_reject_row_mutation"();
CREATE TRIGGER "audit_entry_no_update" BEFORE UPDATE ON "audit_entry"
  FOR EACH ROW EXECUTE FUNCTION "reviewdesk_reject_row_mutation"();
CREATE TRIGGER "audit_entry_no_delete" BEFORE DELETE ON "audit_entry"
  FOR EACH ROW EXECUTE FUNCTION "reviewdesk_reject_row_mutation"();