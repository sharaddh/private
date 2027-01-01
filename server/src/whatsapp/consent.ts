import { isCheckoutPermission, subscriptionFields } from "./subscriptions";
import { prisma } from "../db/prisma";
import { AppError } from "../middleware/errorHandler";
import { maskPhone, normalizePhone } from "./phone";
import type { ConsentCategory, ConsentStatus } from "./types";

export interface ConsentActor {
  id?: string;
  name?: string;
}

export interface ConsentUpdate {
  consentStatus: ConsentStatus;
  transactionalConsent: boolean;
  marketingConsent: boolean;
  source?: string;
  evidence?: string;
}

export function deriveConsentStatus(
  status: ConsentStatus,
  transactional: boolean,
  marketing: boolean
): ConsentStatus {
  if (status === "opted_out") return "opted_out";
  if (transactional || marketing) return "opted_in";
  return status === "opted_in" ? "opted_in" : "unknown";
}

async function findCustomer(branchId: string, customerId: string) {
  const customer = await prisma.customer.findFirst({
    where: { id: customerId, branchId },
    select: { id: true, name: true, mobile: true, branchId: true },
  });
  if (!customer) throw new AppError(404, "Customer not found");
  return customer;
}

// A local preference may be reused only within its branch. Explicit STOP
// requests still apply to the shared sender via WhatsAppSubscription.
async function findInheritedConsent(branchId: string, phoneE164: string | null) {
  if (!phoneE164) return null;
  return prisma.whatsAppPreference.findFirst({
    where: {
      branchId,
      phoneE164,
      consentStatus: "opted_in",
      NOT: { consentSource: { endsWith: "inherited" } },
    },
    orderBy: { consentCapturedAt: "desc" },
    select: {
      transactionalConsent: true,
      marketingConsent: true,
      consentSource: true,
      consentCapturedAt: true,
    },
  });
}

export async function ensurePreference(branchId: string, customerId: string) {
  return preferenceFor(await findCustomer(branchId, customerId));
}

async function preferenceFor(customer: Awaited<ReturnType<typeof findCustomer>>) {
  const { id: customerId, branchId } = customer;
  const normalized = normalizePhone(customer.mobile);
  const [existing, request] = await Promise.all([
    prisma.whatsAppPreference.findUnique({ where: { customerId, branchId } }),
    normalized.valid && normalized.e164
      ? prisma.whatsAppSubscription.findUnique({ where: { phoneE164: normalized.e164 } })
      : null,
  ]);

  // A customer may sign up at the counter before we know their customer ID.
  if (normalized.valid && normalized.e164) {
    const sameNumber = existing?.phoneE164 === normalized.e164;
    const previous = sameNumber
      ? Math.max(existing.consentCapturedAt?.getTime() ?? 0, existing.optedOutAt?.getTime() ?? 0)
      : 0;
    if (
      request &&
      (request.decidedAt.getTime() > previous ||
        (request.choice === "stop" &&
          (request.decidedAt.getTime() === previous ||
            isCheckoutPermission(existing?.consentSource)) &&
          existing?.consentStatus !== "opted_out")) &&
      (request.choice === "stop" || request.choice === "updates")
    ) {
      const changes = {
        phoneE164: normalized.e164,
        phoneCountry: normalized.country,
        phoneValidationStatus: "valid",
        ...(!sameNumber ? { marketingConsent: false } : {}),
        ...subscriptionFields(request.choice, request.decidedAt),
      };
      return prisma.$transaction(async (tx) => {
        const preference = existing
          ? await tx.whatsAppPreference.update({
              where: { id: existing.id, updatedAt: existing.updatedAt },
              data: changes,
            })
          : await tx.whatsAppPreference.create({ data: { branchId, customerId, ...changes } });
        await tx.whatsAppConsentAudit.create({
          data: {
            branchId,
            customerId,
            action: request.choice === "stop" ? "opt_out" : "update",
            fromStatus: existing?.consentStatus ?? "unknown",
            toStatus: changes.consentStatus,
            source: changes.consentSource,
            evidence: changes.consentEvidence,
          },
        });
        return preference;
      });
    }
  }

  if (!existing) {
    const inherited = normalized.valid
      ? await findInheritedConsent(branchId, normalized.e164)
      : null;
    const created = await prisma.whatsAppPreference.create({
      data: {
        branchId,
        customerId,
        phoneE164: normalized.e164,
        phoneCountry: normalized.country,
        phoneValidationStatus: normalized.valid
          ? "valid"
          : normalized.reason === "invalid"
            ? "invalid"
            : "unknown",
        ...(inherited
          ? {
              consentStatus: "opted_in",
              transactionalConsent: inherited.transactionalConsent,
              marketingConsent: inherited.marketingConsent,
              consentSource: inherited.consentSource
                ? `${inherited.consentSource}:inherited`
                : "inherited",
              consentCapturedAt: inherited.consentCapturedAt,
              consentEvidence: null,
              lastConsentUpdatedAt: new Date(),
            }
          : {}),
      },
    });
    if (inherited) {
      await prisma.whatsAppConsentAudit.create({
        data: {
          branchId,
          customerId,
          action: "update",
          fromStatus: "unknown",
          toStatus: "opted_in",
          source: "inherited",
          evidence: `Inherited opt-in for ${normalized.e164}`,
        },
      });
    }
    return created;
  }

  const phoneChanged =
    existing.phoneE164 !== normalized.e164 ||
    existing.phoneValidationStatus !==
      (normalized.valid ? "valid" : normalized.reason === "invalid" ? "invalid" : "unknown");
  const current = phoneChanged
    ? await prisma.whatsAppPreference.update({
        where: { id: existing.id },
        data: {
          phoneE164: normalized.e164,
          phoneCountry: normalized.country,
          // Permission for a previous number must never follow a mobile edit.
          ...(existing.phoneE164 !== normalized.e164 && existing.consentStatus !== "opted_out"
            ? {
                consentStatus: "unknown",
                transactionalConsent: false,
                marketingConsent: false,
                consentSource: null,
                consentEvidence: null,
                consentCapturedAt: null,
                lastConsentUpdatedAt: new Date(),
              }
            : {}),
          phoneValidationStatus: normalized.valid
            ? "valid"
            : normalized.reason === "invalid"
              ? "invalid"
              : "unknown",
        },
      })
    : existing;

  // Legacy inherited rows may include evidence copied from another branch.
  // Revalidate locally without rewriting saved preferences or their audit trail.
  if (current.consentStatus === "opted_in" && current.consentSource?.endsWith("inherited")) {
    const local = await findInheritedConsent(branchId, normalized.e164);
    return {
      ...current,
      consentStatus: local ? "opted_in" : "unknown",
      consentSource: local ? "inherited" : null,
      consentCapturedAt: local?.consentCapturedAt ?? null,
      consentEvidence: null,
      transactionalConsent: !!local?.transactionalConsent && current.transactionalConsent,
      marketingConsent: !!local?.marketingConsent && current.marketingConsent,
    };
  }

  // Check for a direct local opt-in on a previously unknown number.
  if (current.consentStatus !== "unknown" || !normalized.valid) return current;
  const inherited = await findInheritedConsent(branchId, normalized.e164);
  if (!inherited) return current;

  const upgraded = await prisma.whatsAppPreference.update({
    where: { id: current.id },
    data: {
      consentStatus: "opted_in",
      transactionalConsent: inherited.transactionalConsent,
      marketingConsent: inherited.marketingConsent,
      consentSource: inherited.consentSource ? `${inherited.consentSource}:inherited` : "inherited",
      consentCapturedAt: inherited.consentCapturedAt,
      consentEvidence: null,
      lastConsentUpdatedAt: new Date(),
    },
  });
  await prisma.whatsAppConsentAudit.create({
    data: {
      branchId,
      customerId,
      action: "update",
      fromStatus: "unknown",
      toStatus: "opted_in",
      source: "inherited",
      evidence: `Inherited opt-in for ${normalized.e164}`,
    },
  });
  return upgraded;
}

export async function updateConsent(
  branchId: string,
  customerId: string,
  update: ConsentUpdate,
  actor: ConsentActor = {}
) {
  const before = await ensurePreference(branchId, customerId);
  const optedOut = update.consentStatus === "opted_out";
  const transactional = optedOut ? false : Boolean(update.transactionalConsent);
  const marketing = optedOut ? false : Boolean(update.marketingConsent);
  const consentStatus = deriveConsentStatus(update.consentStatus, transactional, marketing);
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    if (optedOut && before.phoneE164) {
      const phoneE164 = before.phoneE164;
      const decision = { choice: "stop", decidedAt: now, messageId: "admin:" + before.id };
      await tx.whatsAppSubscription.upsert({
        where: { phoneE164 },
        create: { phoneE164, ...decision },
        update: decision,
      });
      const others = await tx.whatsAppPreference.findMany({
        where: { phoneE164, id: { not: before.id }, consentStatus: { not: "opted_out" } },
        select: { id: true, branchId: true, customerId: true, consentStatus: true },
      });
      if (others.length) {
        await tx.whatsAppPreference.updateMany({
          where: { id: { in: others.map((p) => p.id) }, phoneE164 },
          data: {
            ...subscriptionFields("stop", now),
            consentSource: "admin",
            consentEvidence: update.evidence || "Phone opted out",
          },
        });
        await tx.whatsAppConsentAudit.createMany({
          data: others.map((p) => ({
            branchId: p.branchId,
            customerId: p.customerId,
            fromStatus: p.consentStatus,
            toStatus: "opted_out",
            action: "opt_out",
            source: "admin",
            actorId: actor.id,
            actorName: actor.name,
          })),
        });
      }
    }
    const preference = await tx.whatsAppPreference.update({
      where: { id: before.id, updatedAt: before.updatedAt },
      data: {
        consentStatus,
        transactionalConsent: transactional,
        marketingConsent: marketing,
        consentSource: update.source || "admin",
        consentCapturedAt: now,
        consentEvidence: update.evidence,
        optedOutAt: optedOut ? now : null,
        lastConsentUpdatedAt: now,
      },
    });

    await tx.whatsAppConsentAudit.create({
      data: {
        branchId,
        customerId,
        action: optedOut ? "opt_out" : "update",
        fromStatus: before.consentStatus,
        toStatus: consentStatus,
        source: update.source || "admin",
        evidence: update.evidence,
        actorId: actor.id,
        actorName: actor.name,
      },
    });

    return preference;
  });
}

export interface EligibilityResult {
  eligible: boolean;
  reason?: string;
  phoneE164?: string;
  customerName?: string;
}

export async function checkEligibility(
  branchId: string,
  customerId: string,
  category: ConsentCategory
): Promise<EligibilityResult> {
  const customer = await prisma.customer.findFirst({
    where: { id: customerId, branchId },
    select: { id: true, branchId: true, name: true, mobile: true },
  });
  if (!customer) return { eligible: false, reason: "customer_not_found" };

  const preference = await preferenceFor(customer);
  if (preference.consentStatus === "opted_out") {
    return { eligible: false, reason: "opted_out", phoneE164: preference.phoneE164 || undefined };
  }
  if (preference.phoneValidationStatus !== "valid" || !preference.phoneE164) {
    return { eligible: false, reason: "invalid_phone" };
  }
  if (category === "marketing") {
    if (preference.consentStatus !== "opted_in" || !preference.marketingConsent) {
      return {
        eligible: false,
        reason: "marketing_consent_missing",
        phoneE164: preference.phoneE164,
        customerName: customer.name,
      };
    }
  } else if (!preference.transactionalConsent) {
    return {
      eligible: false,
      reason: "transactional_consent_missing",
      phoneE164: preference.phoneE164,
      customerName: customer.name,
    };
  }

  return {
    eligible: true,
    phoneE164: preference.phoneE164,
    customerName: customer.name,
  };
}

export async function getCustomerPreferenceView(branchId: string, customerId: string) {
  const customer = await findCustomer(branchId, customerId);
  const preference = await preferenceFor(customer);
  const audits = await prisma.whatsAppConsentAudit.findMany({
    where: { branchId, customerId },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  return {
    customer: { id: customer.id, name: customer.name, mobile: customer.mobile },
    preference: {
      ...preference,
      phoneE164Masked: maskPhone(preference.phoneE164),
    },
    audits,
  };
}

interface AuditCustomerRow {
  id: string;
  name: string;
  mobile: string | null;
  createdAt: Date;
  whatsappPreference: {
    phoneE164: string | null;
    phoneValidationStatus: string;
    consentStatus: string;
    transactionalConsent: boolean;
    marketingConsent: boolean;
  } | null;
}

export async function getConsentAudit(branchId: string) {
  const customers = (await prisma.customer.findMany({
    where: { branchId },
    select: {
      id: true,
      name: true,
      mobile: true,
      createdAt: true,
      whatsappPreference: {
        select: {
          phoneE164: true,
          phoneValidationStatus: true,
          consentStatus: true,
          transactionalConsent: true,
          marketingConsent: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
  })) as AuditCustomerRow[];

  const normalized = new Map<string, string[]>();
  let hasPhone = 0;
  let validPhone = 0;
  let invalidOrMissing = 0;
  let marketingOptedIn = 0;
  let transactionalOptedIn = 0;
  let unknownConsent = 0;
  let optedOut = 0;

  for (const customer of customers) {
    const pref = customer.whatsappPreference;
    const phone = pref?.phoneE164 || normalizePhone(customer.mobile).e164;
    const validation =
      pref?.phoneValidationStatus || (normalizePhone(customer.mobile).valid ? "valid" : "invalid");
    if (customer.mobile || pref?.phoneE164) hasPhone += 1;
    if (phone && validation === "valid") {
      validPhone += 1;
      normalized.set(phone, [...(normalized.get(phone) || []), customer.id]);
    } else {
      invalidOrMissing += 1;
    }
    if (pref?.marketingConsent) marketingOptedIn += 1;
    if (pref?.transactionalConsent) transactionalOptedIn += 1;
    if (!pref || pref.consentStatus === "unknown") unknownConsent += 1;
    if (pref?.consentStatus === "opted_out") optedOut += 1;
  }

  let eligibleMarketing = 0;
  let eligibleTransactional = 0;
  for (const customer of customers) {
    const pref = customer.whatsappPreference;
    const phone = pref?.phoneE164 || normalizePhone(customer.mobile).e164;
    if (!phone || normalized.get(phone)?.length !== 1) continue;
    if (
      pref?.consentStatus === "opted_in" &&
      pref.marketingConsent &&
      pref.phoneValidationStatus === "valid"
    ) {
      eligibleMarketing += 1;
    }
    if (
      pref?.transactionalConsent &&
      pref.consentStatus !== "opted_out" &&
      pref.phoneValidationStatus === "valid"
    ) {
      eligibleTransactional += 1;
    }
  }

  const allDuplicateGroups = [...normalized.entries()].filter(([, ids]) => ids.length > 1);
  const duplicateGroups = allDuplicateGroups
    .map(([phone, ids]) => ({ phoneMasked: maskPhone(phone), count: ids.length }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 100);

  return {
    totalCustomers: customers.length,
    hasPhone,
    validPhone,
    invalidOrMissingPhone: invalidOrMissing,
    duplicatePhoneGroups: allDuplicateGroups.length,
    duplicateCustomers: allDuplicateGroups.reduce((sum, [, ids]) => sum + ids.length, 0),
    marketingOptedIn,
    transactionalOptedIn,
    unknownConsent,
    optedOut,
    eligibleMarketing,
    eligibleTransactional,
    duplicates: duplicateGroups,
  };
}
