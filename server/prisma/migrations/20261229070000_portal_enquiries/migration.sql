-- AlterTable
ALTER TABLE "portal_offers" ADD COLUMN     "banner" TEXT;

-- CreateTable
CREATE TABLE "portal_enquiries" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "reply" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "repliedAt" TIMESTAMP(3),

    CONSTRAINT "portal_enquiries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "portal_enquiries_branchId_repliedAt_createdAt_idx" ON "portal_enquiries"("branchId", "repliedAt", "createdAt");

-- CreateIndex
CREATE INDEX "portal_enquiries_branchId_customerId_createdAt_idx" ON "portal_enquiries"("branchId", "customerId", "createdAt");

-- AddForeignKey
ALTER TABLE "portal_enquiries" ADD CONSTRAINT "portal_enquiries_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("_id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE UNIQUE INDEX "portal_one_pending" ON "portal_enquiries" ("branchId", "customerId") WHERE "repliedAt" IS NULL;
