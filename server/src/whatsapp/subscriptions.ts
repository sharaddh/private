import { prisma } from "../db/prisma";

export const signupText = "Yes, send me order and payment updates from KMJ Optical on WhatsApp.";
export type Choice = "updates" | "stop";

// A checkout records the shop process. It must never supersede an explicit
// STOP just because Meta delivered the webhook after the sale was recorded.
export function isCheckoutPermission(source?: string | null) {
  return source === "order_checkout" || source?.startsWith("order_checkout:") === true;
}

// Keep the customer's latest explicit request even if their first visit hasn't
// been saved yet. Meta can retry and deliver events out of order. STOP wins ties.
export async function recordSubscription(
  phoneE164: string,
  choice: Choice,
  decidedAt: Date,
  messageId: string
) {
  return prisma.$transaction(async (tx) => {
    // Prisma binds dates as timestamptz. Keep the UTC convention used by
    // Prisma DateTime columns regardless of the PostgreSQL session timezone.
    const changed = await tx.$executeRaw`
      INSERT INTO whatsapp_subscriptions ("phoneE164",choice,"decidedAt","messageId")
      VALUES (${phoneE164},${choice},${decidedAt}::timestamptz AT TIME ZONE 'UTC',${messageId})
      ON CONFLICT ("phoneE164") DO UPDATE SET
        choice=EXCLUDED.choice,"decidedAt"=EXCLUDED."decidedAt","messageId"=EXCLUDED."messageId"
      WHERE whatsapp_subscriptions."decidedAt" < EXCLUDED."decidedAt"
         OR (whatsapp_subscriptions."decidedAt" = EXCLUDED."decidedAt"
             AND EXCLUDED.choice='stop' AND whatsapp_subscriptions.choice <> 'stop')
    `;
    if (!changed) return;
    const matches = await tx.whatsAppPreference.findMany({
      where: { phoneE164 },
      select: {
        id: true,
        branchId: true,
        customerId: true,
        consentStatus: true,
        consentCapturedAt: true,
        consentSource: true,
        optedOutAt: true,
      },
    });
    for (const pref of matches) {
      if (
        !(choice === "stop" && isCheckoutPermission(pref.consentSource)) &&
        Math.max(pref.consentCapturedAt?.getTime() ?? 0, pref.optedOutAt?.getTime() ?? 0) >
          decidedAt.getTime()
      )
        continue;
      const changes = subscriptionFields(choice, decidedAt);
      await tx.whatsAppPreference.update({ where: { id: pref.id }, data: changes });
      await tx.whatsAppConsentAudit.create({
        data: {
          branchId: pref.branchId,
          customerId: pref.customerId,
          action: choice === "stop" ? "opt_out" : "update",
          fromStatus: pref.consentStatus,
          toStatus: changes.consentStatus,
          source: changes.consentSource,
          evidence: changes.consentEvidence,
        },
      });
    }
  });
}

export function subscriptionFields(choice: Choice, decidedAt: Date) {
  const stop = choice === "stop";
  return {
    consentStatus: stop ? "opted_out" : "opted_in",
    transactionalConsent: !stop,
    ...(stop ? { marketingConsent: false } : {}),
    consentSource: "whatsapp_inbound",
    consentEvidence: stop ? "Inbound stop keyword received" : signupText,
    consentCapturedAt: decidedAt,
    lastConsentUpdatedAt: decidedAt,
    optedOutAt: stop ? decidedAt : null,
  };
}
