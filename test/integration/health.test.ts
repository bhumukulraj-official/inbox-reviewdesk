// Health endpoint tests (prompt 16; S5 /health/live + /health/ready;
// DEPLOYMENT staging smoke). Readiness must fail when the database is
// unreachable — with an envelope that never leaks the connection string.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import * as liveRoute from "@/app/health/live/route";
import * as readyRoute from "@/app/health/ready/route";
import { getDb } from "@/lib/db";
import { liveResponse, readyResponse } from "@/lib/health";
import { PrismaClient } from "@/generated/prisma/client";

import { testClient } from "./helpers/db";

const SYNTHETIC_CONNECTION = "postgresql://user:synthetic-secret@db:5432/reviewdesk";

let prisma: PrismaClient;

beforeAll(() => {
  prisma = testClient();
});

afterAll(async () => {
  await prisma.$disconnect();
  // The ready-route test may have constructed the getDb singleton; close
  // it so the test run exits cleanly.
  try {
    await getDb().$disconnect();
  } catch {
    // Singleton never constructed — nothing to close.
  }
});

describe("liveness", () => {
  it("returns 200 with a body-free-of-data payload", async () => {
    const response = liveResponse();
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(Object.keys(body)).toEqual(["status"]);
    expect(body.status).toBe("ok");
  });
});

describe("readiness", () => {
  it("returns 200 when the database answers", async () => {
    const response = await readyResponse({
      ping: async () => {
        await prisma.$queryRaw`SELECT 1`;
      },
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toEqual({ status: "ok" });
  });

  it("returns 503 when the database is unreachable, without leaking the connection string", async () => {
    const response = await readyResponse({
      ping: async () => {
        throw new Error(`connect ECONNREFUSED ${SYNTHETIC_CONNECTION}`);
      },
    });
    expect(response.status).toBe(503);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.code).toBe("service_unavailable");
    const raw = JSON.stringify(body);
    expect(raw).not.toContain("postgresql://");
    expect(raw).not.toContain("synthetic-secret");
    expect(raw).not.toContain("ECONNREFUSED");
  });

  it("gives a hanging database query a timeout instead of hanging the probe", async () => {
    const response = await readyResponse({
      ping: () => new Promise<void>((resolve) => setTimeout(resolve, 50)),
      timeoutMs: 10,
    });
    expect(response.status).toBe(503);
  });
});

describe("route wiring", () => {
  it("live route serves the constant 200 payload", async () => {
    const response = liveRoute.GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
  });

  it("ready route pings the configured database", async () => {
    // Point the singleton at the disposable test database: integration
    // tests never touch a shared database (prompt 12 harness rule).
    const testUrl = process.env.DATABASE_URL_TEST;
    expect(testUrl, "DATABASE_URL_TEST must be configured").toBeTruthy();
    process.env.DATABASE_URL = testUrl as string;
    const response = await readyRoute.GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
  });
});
