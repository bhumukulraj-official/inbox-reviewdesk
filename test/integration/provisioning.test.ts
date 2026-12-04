// Operator provisioning tests (prompt 15; G1: one-off script, no signup
// route). Synthetic credentials only; hashes are Argon2id; the test never
// prints the password value.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { PrismaClient } from "@/generated/prisma/client";

import { provisionOperator } from "../../scripts/provision-operator";
import { verifyPassword } from "@/domain/auth/password";
import { testClient, truncateAll } from "./helpers/db";

const FIXED_NOW = new Date("2026-11-01T09:00:00Z");
const SYNTHETIC_PASSWORD = "synthetic-initial-password";

let prisma: PrismaClient;

beforeAll(() => {
  prisma = testClient();
});

beforeEach(async () => {
  await truncateAll(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("provisionOperator (one-off, G1)", () => {
  it("creates the single operator account with an Argon2id hash", async () => {
    const result = await provisionOperator({
      prisma,
      email: "operator@synthetic.test",
      businessName: "Synthetic Provision Business",
      password: SYNTHETIC_PASSWORD,
      newId: () => randomUUID(),
      now: () => FIXED_NOW,
    });
    expect(result.created).toBe(true);
    const account = await prisma.operatorAccount.findUniqueOrThrow({
      where: { email: "operator@synthetic.test" },
    });
    expect(account.passwordHash.startsWith("$argon2id$")).toBe(true);
    expect(account.passwordHash).not.toContain(SYNTHETIC_PASSWORD);
    await expect(verifyPassword(account.passwordHash, SYNTHETIC_PASSWORD)).resolves.toBe(true);
    const business = await prisma.business.findUniqueOrThrow({ where: { id: result.businessId } });
    expect(business.name).toBe("Synthetic Provision Business");
  });

  it("refuses to re-provision the same email without rotation", async () => {
    const args = {
      prisma,
      email: "operator@synthetic.test",
      businessName: "Synthetic Provision Business",
      password: SYNTHETIC_PASSWORD,
      newId: () => randomUUID(),
      now: () => FIXED_NOW,
    };
    await provisionOperator(args);
    await expect(provisionOperator(args)).rejects.toThrow(/already provisioned/i);
  });

  it("rotation replaces the hash and keeps one account", async () => {
    const args = {
      prisma,
      email: "operator@synthetic.test",
      businessName: "Synthetic Provision Business",
      password: SYNTHETIC_PASSWORD,
      newId: () => randomUUID(),
      now: () => FIXED_NOW,
    };
    const first = await provisionOperator(args);
    const rotated = await provisionOperator({
      ...args,
      password: "synthetic-rotated-password",
      rotate: true,
    });
    expect(rotated.operatorId).toBe(first.operatorId);
    const account = await prisma.operatorAccount.findUniqueOrThrow({
      where: { email: "operator@synthetic.test" },
    });
    await expect(verifyPassword(account.passwordHash, "synthetic-rotated-password")).resolves.toBe(
      true,
    );
    const count = await prisma.operatorAccount.count();
    expect(count).toBe(1);
  });

  it("rejects a second operator account on the same business (single-operator pilot)", async () => {
    await provisionOperator({
      prisma,
      email: "operator@synthetic.test",
      businessName: "Synthetic Provision Business",
      password: SYNTHETIC_PASSWORD,
      newId: () => randomUUID(),
      now: () => FIXED_NOW,
    });
    await expect(
      provisionOperator({
        prisma,
        email: "second@synthetic.test",
        businessName: "Synthetic Provision Business",
        password: "synthetic-second-password",
        newId: () => randomUUID(),
        now: () => FIXED_NOW,
      }),
    ).rejects.toThrow(/already has an operator/i);
  });

  it("rejects an invalid email", async () => {
    await expect(
      provisionOperator({
        prisma,
        email: "not-an-email",
        businessName: "Synthetic Provision Business",
        password: SYNTHETIC_PASSWORD,
        newId: () => randomUUID(),
        now: () => FIXED_NOW,
      }),
    ).rejects.toThrow();
  });
});
