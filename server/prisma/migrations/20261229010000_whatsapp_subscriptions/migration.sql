CREATE TABLE "whatsapp_subscriptions" (
  "phoneE164" TEXT PRIMARY KEY,
  "choice" TEXT NOT NULL,
  "decidedAt" TIMESTAMP(3) NOT NULL,
  "messageId" TEXT NOT NULL
);

CREATE INDEX "whatsapp_preferences_phoneE164_consentStatus_idx"
  ON "whatsapp_preferences" ("phoneE164", "consentStatus");
