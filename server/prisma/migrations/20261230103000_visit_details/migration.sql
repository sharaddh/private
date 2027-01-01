ALTER TABLE "prescriptions" ADD COLUMN "pdRight" TEXT, ADD COLUMN "pdLeft" TEXT;
ALTER TABLE "orders" ADD COLUMN "lensDetails" JSONB;
ALTER TABLE "bills" ADD COLUMN "discountDetails" JSONB;
CREATE TABLE "visit_options" (
  "branchId" TEXT NOT NULL REFERENCES "branches"("_id") ON DELETE CASCADE,
  "field" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  PRIMARY KEY ("branchId","field","value")
);
