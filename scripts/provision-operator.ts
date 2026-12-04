import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

import { hashPassword } from "@/domain/auth/password";

import type { PrismaClient } from "@/generated/prisma/client";

export interface ProvisionOperatorArgs {
  prisma: PrismaClient;
  email: string;
  businessName: string;
  password: string;
  rotate?: boolean;
  newId: () => string;
  now: () => Date;
}

export interface ProvisionResult {
  created: boolean;
  operatorId: string;
  businessId: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

// One-off operator provisioning (G1): no signup route exists anywhere in
// the app; this script runs once per environment with DATABASE_URL set.
// Refuses to overwrite an existing password unless --rotate is passed.
export async function provisionOperator(args: ProvisionOperatorArgs): Promise<ProvisionResult> {
  if (!EMAIL_PATTERN.test(args.email)) {
    throw new Error("email must be a valid address");
  }
  if (args.password.length < 12) {
    throw new Error("password must be at least 12 characters");
  }
  const passwordHash = await hashPassword(args.password);

  return args.prisma.$transaction(async (tx) => {
    const existingAccount = await tx.operatorAccount.findUnique({ where: { email: args.email } });
    if (existingAccount) {
      if (!args.rotate) {
        throw new Error("email already provisioned; re-run with rotation to replace the password");
      }
      await tx.operatorAccount.update({
        where: { id: existingAccount.id },
        data: { passwordHash, updatedAt: args.now() },
      });
      return {
        created: false,
        operatorId: existingAccount.id,
        businessId: existingAccount.businessId,
      };
    }
    let business = await tx.business.findUnique({ where: { name: args.businessName } });
    if (!business) {
      business = await tx.business.create({ data: { id: args.newId(), name: args.businessName } });
    }
    const otherAccounts = await tx.operatorAccount.count({ where: { businessId: business.id } });
    if (otherAccounts > 0) {
      throw new Error("business already has an operator; the pilot is single-operator (G1)");
    }
    const operator = await tx.operatorAccount.create({
      data: {
        id: args.newId(),
        businessId: business.id,
        email: args.email,
        passwordHash,
        createdAt: args.now(),
        updatedAt: args.now(),
      },
    });
    return { created: true, operatorId: operator.id, businessId: business.id };
  });
}

async function main(): Promise<void> {
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const { PrismaClient: GeneratedPrismaClient } = await import("@/generated/prisma/client");
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required");
  const email = process.env.OPERATOR_EMAIL;
  const businessName = process.env.OPERATOR_BUSINESS_NAME;
  const password = process.env.OPERATOR_PASSWORD;
  if (!email || !businessName || !password) {
    throw new Error("OPERATOR_EMAIL, OPERATOR_BUSINESS_NAME and OPERATOR_PASSWORD are required");
  }
  const prisma = new GeneratedPrismaClient({ adapter: new PrismaPg({ connectionString }) });
  const result = await provisionOperator({
    prisma,
    email,
    businessName,
    password,
    rotate: process.argv.includes("--rotate"),
    newId: randomUUID,
    now: () => new Date(),
  });
  await prisma.$disconnect();
  // Counts and ids only — never the credential (G12).
  console.log(JSON.stringify({ provisioned: result.created, operatorId: result.operatorId }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "provisioning failed");
    process.exitCode = 1;
  });
}
