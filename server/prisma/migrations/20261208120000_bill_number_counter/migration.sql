-- Atomic daily bill-number sequence.
--
-- Global per IST business date (matches the previous count-based scheme and the
-- existing @@unique([branchId, billNumber]) constraint). The counter is only a
-- generator: existing Bill rows are never updated or renumbered.
CREATE TABLE "bill_number_counters" (
    "dateKey" TEXT NOT NULL,
    "lastNumber" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bill_number_counters_pkey" PRIMARY KEY ("dateKey")
);

-- Seed from bills created before this counter existed, so the first generated
-- number for an already-used day continues after the highest existing one
-- instead of colliding. Only canonical BILL-YYYYMMDD-NNNN numbers are counted;
-- legacy/workspace-format numbers are ignored.
INSERT INTO "bill_number_counters" ("dateKey", "lastNumber", "updated_at")
SELECT
    SUBSTRING("billNumber" FROM 6 FOR 8) AS "dateKey",
    MAX(SUBSTRING("billNumber" FROM 15)::int) AS "lastNumber",
    CURRENT_TIMESTAMP
FROM "bills"
WHERE "billNumber" ~ '^BILL-[0-9]{8}-[0-9]+$'
GROUP BY SUBSTRING("billNumber" FROM 6 FOR 8)
ON CONFLICT ("dateKey") DO NOTHING;
