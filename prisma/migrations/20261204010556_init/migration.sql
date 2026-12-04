-- Rollback note (prompt 14): this migration creates the initial schema. A reviewed
-- manual rollback would drop the tables, indexes and enums it creates. Per
-- docs/operations/DEPLOYMENT.md, schema rollback may require a forward fix or
-- a restore; do not promise automatic down migrations.
-- CreateEnum
CREATE TYPE "ReviewStatus" AS ENUM ('received', 'unanswered', 'answered', 'drafted', 'posted', 'unposted');

-- CreateEnum
CREATE TYPE "TemplateStatus" AS ENUM ('approved', 'retired');

-- CreateEnum
CREATE TYPE "PostedMarkStatus" AS ENUM ('posted', 'unposted');

-- CreateEnum
CREATE TYPE "AuditOutcome" AS ENUM ('success', 'denied');

-- CreateTable
CREATE TABLE "business" (
    "id" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "business_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "review" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "seedReviewId" VARCHAR(120) NOT NULL,
    "seedVersion" INTEGER NOT NULL,
    "sourceLabel" VARCHAR(40) NOT NULL,
    "locationLabel" VARCHAR(200) NOT NULL,
    "rating" INTEGER NOT NULL,
    "authorLabel" VARCHAR(200) NOT NULL,
    "text" VARCHAR(4000) NOT NULL,
    "reviewedAt" TIMESTAMPTZ NOT NULL,
    "status" "ReviewStatus" NOT NULL DEFAULT 'received',
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "review_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reply_template" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "rating" INTEGER NOT NULL,
    "version" INTEGER NOT NULL,
    "body" VARCHAR(4000) NOT NULL,
    "variables" TEXT[],
    "status" "TemplateStatus" NOT NULL DEFAULT 'approved',
    "approvedBy" VARCHAR(120) NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reply_template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reply_draft" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "reviewId" UUID NOT NULL,
    "templateId" UUID NOT NULL,
    "templateVersion" INTEGER NOT NULL,
    "text" VARCHAR(4000) NOT NULL,
    "editedBy" VARCHAR(120) NOT NULL,
    "version" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reply_draft_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "posted_mark" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "replyDraftId" UUID NOT NULL,
    "status" "PostedMarkStatus" NOT NULL,
    "externalReference" VARCHAR(200),
    "postedAt" TIMESTAMPTZ NOT NULL,
    "actor" VARCHAR(120) NOT NULL,
    "reason" VARCHAR(500),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "posted_mark_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_entry" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "actor" VARCHAR(120) NOT NULL,
    "action" VARCHAR(40) NOT NULL,
    "resource" VARCHAR(40) NOT NULL,
    "outcome" "AuditOutcome" NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_entry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "business_name_key" ON "business"("name");

-- CreateIndex
CREATE INDEX "review_businessId_status_reviewedAt_seedReviewId_idx" ON "review"("businessId", "status", "reviewedAt", "seedReviewId");

-- CreateIndex
CREATE UNIQUE INDEX "review_businessId_seedReviewId_key" ON "review"("businessId", "seedReviewId");

-- CreateIndex
CREATE UNIQUE INDEX "reply_template_businessId_rating_version_key" ON "reply_template"("businessId", "rating", "version");

-- CreateIndex
CREATE INDEX "reply_draft_businessId_idx" ON "reply_draft"("businessId");

-- CreateIndex
CREATE INDEX "reply_draft_templateId_idx" ON "reply_draft"("templateId");

-- CreateIndex
CREATE UNIQUE INDEX "reply_draft_reviewId_version_key" ON "reply_draft"("reviewId", "version");

-- CreateIndex
CREATE INDEX "posted_mark_businessId_idx" ON "posted_mark"("businessId");

-- CreateIndex
CREATE INDEX "posted_mark_replyDraftId_idx" ON "posted_mark"("replyDraftId");

-- CreateIndex
CREATE INDEX "audit_entry_businessId_idx" ON "audit_entry"("businessId");

-- CreateIndex
CREATE INDEX "audit_entry_businessId_createdAt_idx" ON "audit_entry"("businessId", "createdAt");

-- AddForeignKey
ALTER TABLE "review" ADD CONSTRAINT "review_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reply_template" ADD CONSTRAINT "reply_template_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reply_draft" ADD CONSTRAINT "reply_draft_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reply_draft" ADD CONSTRAINT "reply_draft_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "review"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reply_draft" ADD CONSTRAINT "reply_draft_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "reply_template"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "posted_mark" ADD CONSTRAINT "posted_mark_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "posted_mark" ADD CONSTRAINT "posted_mark_replyDraftId_fkey" FOREIGN KEY ("replyDraftId") REFERENCES "reply_draft"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_entry" ADD CONSTRAINT "audit_entry_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
