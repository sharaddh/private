ALTER TABLE "whatsapp_settings" ADD COLUMN "portalOtpEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "portal_access"
 ADD COLUMN "challengeHash" TEXT,
 ADD COLUMN "otpHash" TEXT,
 ADD COLUMN "otpExpires" TIMESTAMP(3),
 ADD COLUMN "otpFailures" INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX "portal_access_challengeHash_key" ON "portal_access"("challengeHash");
