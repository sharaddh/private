-- Incremental sync change log (branch-scoped)
CREATE TABLE "sync_changes" (
    "id" BIGSERIAL NOT NULL,
    "branchId" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT NOT NULL DEFAULT '',
    "operation" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sync_changes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "sync_changes_branchId_id_idx" ON "sync_changes"("branchId", "id");
