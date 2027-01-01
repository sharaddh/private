import type { Prisma } from "@prisma/client";
import { AppError } from "../middleware/errorHandler";
import type { JwtPayload } from "../types";
import { normalizePhone } from "./phone";

// Keep support for older clients that explicitly submit a phone at the counter.
export async function captureCounterConsent(
  tx: Prisma.TransactionClient,
  branchId: string,
  customerId: string,
  mobile: string,
  source: "customer_registration" | "order_entry",
  actor?: JwtPayload
) {
  return applyPermission(tx, branchId, customerId, { source, mobile, actor });
}

// KMJ collects permission for order and payment updates outside the app when
// placing an order. Only a new confirmation can invoke this checkout path.
export async function recordCheckoutPermission(
  tx: Prisma.TransactionClient,
  branchId: string,
  customerId: string,
  orderId: string
) {
  return applyPermission(tx, branchId, customerId, { source: "order_checkout", orderId });
}

type PermissionInput =
  | { source: "customer_registration" | "order_entry"; mobile: string; actor?: JwtPayload }
  | { source: "order_checkout"; orderId: string };

async function applyPermission(
  tx: Prisma.TransactionClient,
  branchId: string,
  customerId: string,
  input: PermissionInput
) {
  const { source } = input;
  const checkout = input.source === "order_checkout";
  const actor = checkout ? undefined : input.actor;
  const customer = await tx.customer.findFirst({
    where: {
      id: customerId,
      branchId,
      ...(checkout ? { orders: { some: { id: input.orderId, branchId, status: "Ordered" } } } : {}),
    },
    select: { mobile: true },
  });
  const phone = normalizePhone(checkout ? customer?.mobile : input.mobile);
  if (!phone.valid || !phone.e164) {
    if (checkout) return;
    throw new AppError(400, "Enter a valid mobile number or uncheck WhatsApp updates.");
  }
  if (!customer || (!checkout && normalizePhone(customer.mobile).e164 !== phone.e164)) {
    if (checkout) return;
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
    if (checkout) return;
    throw new AppError(
      409,
      "Customer opted out. Uncheck WhatsApp updates to continue. An admin can review consent in Communications."
    );
  }
  const sameNumber = previous?.phoneE164 === phone.e164;
  const inherited = previous?.consentSource?.endsWith("inherited");
  if (
    !inherited &&
    sameNumber &&
    previous.transactionalConsent &&
    previous.consentStatus === "opted_in"
  )
    return;

  const now = new Date();
  const evidence = checkout
    ? `Order ${input.orderId}. KMJ collects permission for order and payment updates at checkout outside the app.`
    : "Staff confirmed customer permission for WhatsApp transaction updates at the counter.";
  const data = {
    phoneE164: phone.e164,
    phoneCountry: phone.country,
    phoneValidationStatus: "valid",
    consentStatus: "opted_in",
    transactionalConsent: true,
    ...(sameNumber && !inherited ? {} : { marketingConsent: false }),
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
    if (!changed.count && checkout) return;
    if (!changed.count) throw new AppError(409, "Consent changed. Refresh and try again.");
  } else if (checkout) {
    // A simultaneous order or opt-out may have created the preference.
    const created = await tx.whatsAppPreference.createMany({
      data: [{ branchId, customerId, ...data }],
      skipDuplicates: true,
    });
    if (!created.count) return;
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
