-- Rollback note (prompt 15): a reviewed manual rollback would drop the
-- operator_account table and its indexes. Per docs/operations/DEPLOYMENT.md,
-- schema rollback may require a forward fix or a restore; no automatic down
-- migration is promised.
-- CreateTable
CREATE TABLE "operator_account" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "email" VARCHAR(200) NOT NULL,
    "passwordHash" VARCHAR(255) NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "operator_account_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "operator_account_businessId_key" ON "operator_account"("businessId");

-- CreateIndex
CREATE UNIQUE INDEX "operator_account_email_key" ON "operator_account"("email");

-- AddForeignKey
ALTER TABLE "operator_account" ADD CONSTRAINT "operator_account_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
