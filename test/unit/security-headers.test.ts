// Security headers configuration test (prompt 16; 02-STANDARDS.md §S1
// transport and headers: CSP, HSTS, no-sniff, referrer, frame restrictions).
// Reads the headers() the next.config declares — the live check on a
// rendered page and an API response happens in the dev-server smoke.
import { describe, expect, it } from "vitest";

import nextConfig from "../../next.config";

interface HeaderGroup {
  source: string;
  headers: Array<{ key: string; value: string }>;
}

async function headerMap(): Promise<Record<string, string>> {
  const headersFn = nextConfig.headers;
  expect(typeof headersFn).toBe("function");
  const groups = (await (headersFn as () => Promise<HeaderGroup[]>)()) as HeaderGroup[];
  const all = groups.find((group) => group.source === "/(.*)");
  expect(all).toBeDefined();
  const map: Record<string, string> = {};
  for (const header of all?.headers ?? []) map[header.key] = header.value;
  return map;
}

describe("security headers (S1)", () => {
  it("sets CSP, HSTS, nosniff, referrer policy and frame restrictions on all routes", async () => {
    const headers = await headerMap();
    expect(headers["Content-Security-Policy"]).toContain("default-src 'self'");
    expect(headers["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
    expect(headers["Content-Security-Policy"]).toContain("object-src 'none'");
    expect(headers["Content-Security-Policy"]).toContain("base-uri 'self'");
    expect(headers["Strict-Transport-Security"]).toContain("max-age=31536000");
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(headers["Referrer-Policy"]).toBe("no-referrer");
    expect(headers["X-Frame-Options"]).toBe("DENY");
  });

  it("does not grant any cross-origin CORS header by default", async () => {
    const headers = await headerMap();
    const corsKeys = Object.keys(headers).filter((key) =>
      key.toLowerCase().startsWith("access-control-"),
    );
    expect(corsKeys).toEqual([]);
  });
});
