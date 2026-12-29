import { createHash, randomBytes, randomInt } from "node:crypto";
import { prisma } from "../db/prisma";
import { AppError } from "../middleware/errorHandler";
import { getWhatsAppConfig, isMetaConfigured } from "./config";
import { getConfigBranchId } from "./configBranch";
import { normalizeToE164 } from "./phone";
import { getWhatsAppProvider } from "./provider-factory";
import { LOGIN_TEMPLATE } from "./templateApproval";

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
export const portalIdentity = (c: { name: string; mobile: string | null }) =>
  hash(JSON.stringify([c.name, c.mobile]));
export const normalizeName = (name: string) =>
  name.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
export const newChallenge = () => randomBytes(32).toString("base64url");
const lifetime = 300_000;
const clear = { challengeHash: null, otpHash: null, otpExpires: null, otpFailures: 0 };

// An accepted confirmation establishes an identity snapshot. Never replace a
// personal code, a locked account, an expired private link or a revocation.
export async function enrollPortal(
  customerId: string,
  branchId: string,
  name: string,
  mobile: string
) {
  await prisma.portalAccess.createMany({
    data: {
      customerId,
      branchId,
      identityHash: portalIdentity({ name, mobile }),
      linkHash: hash(newChallenge()),
    },
    skipDuplicates: true,
  });
}

export async function otpEnabled() {
  const cfg = getWhatsAppConfig();
  if (cfg.provider !== "meta" || !cfg.sendEnabled || !isMetaConfigured(cfg)) return false;
  const config = await prisma.whatsAppSetting.findUnique({
    where: { branchId: await getConfigBranchId() },
    select: { portalOtpEnabled: true, sendEnabled: true, killSwitch: true },
  });
  return Boolean(config?.portalOtpEnabled && config.sendEnabled && !config.killSwitch);
}

async function recipient(phoneE164: string, requestedName?: string) {
  const matches = await prisma.whatsAppPreference.findMany({
    where: { phoneE164 },
    take: 2,
    select: {
      consentStatus: true,
      transactionalConsent: true,
      phoneValidationStatus: true,
      branchId: true,
      customer: {
        select: {
          id: true,
          branchId: true,
          name: true,
          mobile: true,
          branch: { select: { isActive: true } },
          portalAccess: true,
        },
      },
    },
  });
  const pref = matches[0];
  if (
    matches.length !== 1 ||
    !pref.transactionalConsent ||
    pref.consentStatus !== "opted_in" ||
    pref.phoneValidationStatus !== "valid"
  )
    return;
  const c = pref.customer;
  if (requestedName !== undefined && normalizeName(c.name) !== normalizeName(requestedName)) return;
  if (
    !c.mobile ||
    !c.branch.isActive ||
    pref.branchId !== c.branchId ||
    normalizeToE164(c.mobile) !== phoneE164
  )
    return;
  // A relative may share this number without a WhatsApp preference row.
  const number = phoneE164.slice(-10);
  const duplicates = await prisma.$queryRaw<{ id: string }[]>`
 SELECT "_id" AS id FROM "customers"
 WHERE "_id" <> ${c.id} AND RIGHT(regexp_replace("mobile", '[^0-9]', '', 'g'),10)=${number}
 LIMIT 1`;
  if (duplicates.length) return;
  const stop = await prisma.whatsAppSubscription.findUnique({ where: { phoneE164 } });
  if (stop?.choice === "stop") return;
  let a = c.portalAccess;
  if (!a && requestedName !== undefined) {
    // Insert only. A concurrent revocation or existing grant must survive.
    await enrollPortal(c.id, c.branchId, c.name, c.mobile);
    a = await prisma.portalAccess.findUnique({ where: { customerId: c.id } });
  }
  if (
    !a ||
    a.expiresAt ||
    a.failures >= 5 ||
    a.branchId !== c.branchId ||
    a.identityHash !== portalIdentity(c)
  )
    return;
  return { c, a };
}

export async function requestOtp(name: string, mobile: string, challenge: string) {
  const phone = normalizeToE164(mobile);
  if (!phone || !(await otpEnabled())) return;
  const eligible = await recipient(phone, name);
  if (!eligible) return;
  const { a } = eligible;
  const code = randomInt(100000, 1000000).toString();
  const challengeHash = hash(challenge);
  // The browser holds the challenge. Neither the challenge nor code is logged.
  const claimed = await prisma.portalAccess.updateMany({
    where: {
      customerId: a.customerId,
      linkHash: a.linkHash,
      failures: { lt: 5 },
      expiresAt: null,
      OR: [{ otpExpires: null }, { otpExpires: { lte: new Date(Date.now() + lifetime - 60000) } }],
    },
    data: {
      challengeHash,
      otpHash: hash(challenge + "." + code),
      otpExpires: new Date(Date.now() + lifetime),
      otpFailures: 0,
    },
  });
  if (!claimed.count) return;
  const key = "portal:" + challengeHash;
  const message = await prisma.whatsAppMessage.create({
    data: {
      branchId: a.branchId,
      customerId: a.customerId,
      phoneE164: phone,
      category: "authentication",
      templateName: LOGIN_TEMPLATE,
      languageCode: "en",
      contentPreview: "Customer requested a portal sign-in code",
      idempotencyKey: key,
      status: "submitting",
    },
  });
  try {
    const result = await getWhatsAppProvider().sendTemplate({
      to: phone,
      templateName: LOGIN_TEMPLATE,
      languageCode: "en",
      bodyParameters: [code],
      idempotencyKey: key,
    });
    await prisma.whatsAppMessage.update({
      where: { id: message.id },
      data: {
        status: "submitted",
        providerMessageId: result.providerMessageId,
        submittedAt: result.acceptedAt,
        providerStatus: result.providerStatus,
      },
    });
  } catch {
    await prisma.whatsAppMessage.update({
      where: { id: message.id },
      data: {
        status: "failed",
        failedAt: new Date(),
        errorMessageSafe: "Could not confirm login code delivery. No automatic retry.",
      },
    });
  }
}
export async function verifyOtp(challenge: string, code: string) {
  const denied = new AppError(
    401,
    "Invalid or expired code. Request a new code or use your personal code."
  );
  const active = {
    challengeHash: hash(challenge),
    otpExpires: { gt: new Date() },
    expiresAt: null,
    failures: { lt: 5 },
    otpFailures: { lt: 5 },
  };
  const otpHash = hash(challenge + "." + code);
  const grant = await prisma.portalAccess.findFirst({
    where: active,
    select: { customerId: true, otpHash: true, customer: { select: { mobile: true } } },
  });
  if (!grant || !(await otpEnabled())) throw denied;
  if (grant.otpHash !== otpHash) {
    await prisma.portalAccess.updateMany({
      where: active,
      data: { otpFailures: { increment: 1 } },
    });
    throw denied;
  }
  const phone = normalizeToE164(grant.customer.mobile);
  const eligible = phone && (await recipient(phone));
  if (!eligible || eligible.c.id !== grant.customerId) throw denied;
  const session = newChallenge();
  const sessionEnd = portalSessionEnd();
  const result = await prisma.portalAccess.updateMany({
    where: { ...active, otpExpires: { gt: new Date() }, otpHash, customerId: grant.customerId },
    data: { ...clear, sessionHash: hash(session), sessionEnd },
  });
  if (!result.count) throw denied;
  return { session, sessionEnd };
}

export function portalSessionEnd(start = new Date()) {
  const end = new Date(start);
  end.setUTCMonth(start.getUTCMonth() + 4, 0);
  end.setUTCDate(Math.min(start.getUTCDate(), end.getUTCDate()));
  return end;
}
