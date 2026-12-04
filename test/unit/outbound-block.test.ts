import http from "node:http";
import https from "node:https";
import { describe, expect, it } from "vitest";

// X-NET1 harness proof (prompt 12): any test that attempts an outbound HTTP
// request must fail under the block. These calls never leave the process.
describe("test harness outbound-HTTP block (X-NET1)", () => {
  it("fails an attempted fetch to an external host", () => {
    expect(() => fetch("https://example.com")).toThrow(/X-NET1/);
  });

  it("fails an attempted http.request", () => {
    expect(() => http.request("https://example.com")).toThrow(/X-NET1/);
  });

  it("fails an attempted https.get", () => {
    expect(() => https.get("https://example.com")).toThrow(/X-NET1/);
  });
});
