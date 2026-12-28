import type { Prisma } from "@prisma/client";
import { AppError } from "../middleware/errorHandler";
import type { JwtPayload } from "../types";
import { normalizePhone } from "./phone";

// Only an explicit, phone-bound choice can grant transaction updates. An
// unchecked box omits this call, leaving all existing preferences untouched.
export async function captureCounterConsent(
  tx: Prisma.TransactionClient,
  branchId: string,
  customerId: string,
  mobile: string,
  source: "customer_registration" | "order_entry",
  actor?: JwtPayload
) {
  const phone = normalizePhone(mobile);
  if (!phone.valid || !phone.e164) {
    throw new AppError(400, "Enter a valid mobile number or uncheck WhatsApp updates.");
  }
  const customer = await tx.customer.findFirst({
    where: { id: customerId, branchId },
    select: { mobile: true },
  });
  if (!customer || normalizePhone(customer.mobile).e164 !== phone.e164) {
    throw new AppError(
      409,
      "Customer number changed. Refresh and confirm WhatsApp permission again."
    );
  }
  const previous = await tx.whatsAppPreference.findUnique({ where: { customerId } });
  const optOut = await tx.whatsAppPreference.findFirst({
    where: { phoneE164: phone.e164, consentStatus: "opted_out" },
    select: { id: true },
  });
  const request = await tx.whatsAppSubscription.findUnique({ where: { phoneE164: phone.e164 } });
  if (request?.choice === "stop" || optOut || previous?.consentStatus === "opted_out") {
    throw new AppError(
      409,
      "Customer opted out. Uncheck WhatsApp updates to continue. An admin can review consent in Communications."
    );
  }
  const sameNumber = previous?.phoneE164 === phone.e164;
  if (sameNumber && previous.transactionalConsent && previous.consentStatus === "opted_in") return;

  const now = new Date();
  const evidence =
    "Staff confirmed customer permission for WhatsApp transaction updates at the counter.";
  const data = {
    phoneE164: phone.e164,
    phoneCountry: phone.country,
    phoneValidationStatus: "valid",
    consentStatus: "opted_in",
    transactionalConsent: true,
    ...(sameNumber ? {} : { marketingConsent: false }),
    consentSource: source,
    consentCapturedAt: now,
    consentEvidence: evidence,
    lastConsentUpdatedAt: now,
  };
  if (previous) {
    const changed = await tx.whatsAppPreference.updateMany({
      where: {
        id: previous.id,
        branchId,
        updatedAt: previous.updatedAt,
        consentStatus: { not: "opted_out" },
      },
      data,
    });
    if (!changed.count) throw new AppError(409, "Consent changed. Refresh and try again.");
  } else {
    await tx.whatsAppPreference.create({ data: { branchId, customerId, ...data } });
  }
  await tx.whatsAppConsentAudit.create({
    data: {
      branchId,
      customerId,
      action: "update",
      fromStatus: previous?.consentStatus ?? "unknown",
      toStatus: "opted_in",
      source,
      evidence,
      actorId: actor?.sub,
      actorName: actor?.username,
    },
  });
}
