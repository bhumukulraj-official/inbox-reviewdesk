// Version guard tests (prompt 16; S6: 409 on stale reply or mark writes;
// PILOT_SPEC F2–F4 error states: a stale write leaves prior state unchanged
// and asks for refresh). Pure unit — no DB.
import { describe, expect, it } from "vitest";

import { assertVersion, StaleVersionError } from "@/domain/reply/assert-version";
import { mapErrorToResponse } from "@/lib/errors";

describe("assertVersion (S6)", () => {
  it("passes silently when the versions match", () => {
    expect(() => assertVersion(3, 3)).not.toThrow();
    expect(() => assertVersion(1, 1)).not.toThrow();
  });

  it("throws a typed stale-version error carrying both numbers", () => {
    let caught: unknown;
    try {
      assertVersion(2, 3);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(StaleVersionError);
    const stale = caught as StaleVersionError;
    expect(stale.status).toBe(409);
    expect(stale.code).toBe("stale_version");
    expect(stale.expectedVersion).toBe(2);
    expect(stale.actualVersion).toBe(3);
  });

  it("maps to a 409 envelope whose message asks for a refresh, without data", async () => {
    const response = mapErrorToResponse(new StaleVersionError(2, 3));
    expect(response.status).toBe(409);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.code).toBe("stale_version");
    expect((body.message as string).toLowerCase()).toContain("reload");
    // No review/reply text and no stack in the envelope.
    const raw = JSON.stringify(body);
    expect(raw).not.toContain("at ");
  });
});
