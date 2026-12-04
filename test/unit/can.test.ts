// Capability matrix tests (prompt 15; X-SEC1 foundation; 02-STANDARDS.md §S1:
// "Test each actor against each forbidden action"). Table-driven: every actor
// kind against every action; forbidden pairs must deny.
import { describe, expect, it } from "vitest";

import { AUTH_ACTIONS, can, type Actor } from "@/domain/auth/can";

const operator: Actor = { kind: "operator", actorId: "op-1", businessId: "biz-1" };
const worker: Actor = { kind: "worker", actorId: "svc-1", businessId: "biz-1" };
const anonymous: Actor = { kind: "anonymous" };

// Expected matrix from docs/product/PILOT_SPEC.md §Roles and permissions and
// SPEC-LOCK G2. Anything not listed here must deny (deny by default).
const expected: Record<string, { operator: boolean; worker: boolean }> = {
  read_reviews: { operator: true, worker: true },
  replace_seed: { operator: true, worker: false },
  read_templates: { operator: true, worker: true },
  write_templates: { operator: true, worker: false },
  create_fill_draft: { operator: true, worker: true },
  save_reply_edit: { operator: true, worker: false },
  mark_posted: { operator: true, worker: false },
  unpost: { operator: true, worker: false },
  read_audit: { operator: true, worker: false },
};

describe("can() capability matrix (X-SEC1)", () => {
  it.each(AUTH_ACTIONS)("covers action %s for all three actor kinds", (action) => {
    expect(can(operator, action)).toBe(true);
    expect(can(worker, action)).toBe(expected[action].worker);
    expect(can(anonymous, action)).toBe(false);
  });

  it("denies every forbidden pair explicitly", () => {
    const forbidden = AUTH_ACTIONS.filter((a) => !expected[a].worker);
    expect(forbidden).toEqual([
      "replace_seed",
      "write_templates",
      "save_reply_edit",
      "mark_posted",
      "unpost",
      "read_audit",
    ]);
    for (const action of forbidden) {
      expect(can(worker, action)).toBe(false);
      expect(can(anonymous, action)).toBe(false);
    }
  });

  it("anonymous is denied every action (no access at all)", () => {
    for (const action of AUTH_ACTIONS) {
      expect(can(anonymous, action)).toBe(false);
    }
  });

  it("rejects an unknown action or mismatched resource", () => {
    // @ts-expect-error deliberately invalid action to prove fail-closed behaviour
    expect(can(operator, "publish_to_google")).toBe(false);
    expect(can(operator, "mark_posted", "review")).toBe(false);
    expect(can(operator, "mark_posted", "posted_mark")).toBe(true);
  });
});
