-- CreateTable
CREATE TABLE "portal_access" (
    "customerId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "linkHash" TEXT NOT NULL,
    "identityHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "sessionHash" TEXT,
    "sessionEnd" TIMESTAMP(3),

    CONSTRAINT "portal_access_pkey" PRIMARY KEY ("customerId")
);

-- CreateTable
CREATE TABLE "portal_offers" (
    "branchId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "portal_offers_pkey" PRIMARY KEY ("branchId")
);

-- CreateIndex
CREATE UNIQUE INDEX "portal_access_linkHash_key" ON "portal_access"("linkHash");

-- CreateIndex
CREATE UNIQUE INDEX "portal_access_sessionHash_key" ON "portal_access"("sessionHash");

-- AddForeignKey
ALTER TABLE "portal_access" ADD CONSTRAINT "portal_access_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal_offers" ADD CONSTRAINT "portal_offers_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("_id") ON DELETE CASCADE ON UPDATE CASCADE;
