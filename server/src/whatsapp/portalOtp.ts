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
export const newChallenge = () => randomBytes(32).toString("base64url");
const lifetime = 300_000;
const clear = { challengeHash: null, otpHash: null, otpExpires: null, otpFailures: 0 };

// Never replace an existing identity snapshot or revocation.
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

// Match formatted local numbers too. A suffix is only a candidate filter.
async function profiles(phone: string) {
  const suffix = phone.replace(/\D/g, "").slice(-8);
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT "_id" AS id FROM "customers"
    WHERE regexp_replace("mobile", '[^0-9]', '', 'g') LIKE ${"%" + suffix}`;
  const customers = await prisma.customer.findMany({
    where: { id: { in: rows.map((row) => row.id) }, branch: { isActive: true } },
    orderBy: { id: "asc" },
    select: {
      id: true,
      name: true,
      mobile: true,
      branchId: true,
      branch: { select: { name: true } },
      portalAccess: true,
    },
  });
  const matches = customers.filter((c) => normalizeToE164(c.mobile) === phone);
  if (!matches.length)
    throw new AppError(404, "Unregistered number. Contact KMJ Optical to register.");
  // The sign-in button requests one authentication message only. Do not
  // subscribe this number to order updates or marketing.
  const [subscription, optOut] = await Promise.all([
    prisma.whatsAppSubscription.findUnique({ where: { phoneE164: phone } }),
    prisma.whatsAppPreference.findFirst({
      where: { phoneE164: phone, consentStatus: "opted_out" },
      select: { id: true },
    }),
  ]);
  if (subscription?.choice === "stop" || optOut)
    throw new AppError(403, "WhatsApp messages are disabled for this number. Contact KMJ Optical.");
  const eligible = matches.filter((c) => {
    const a = c.portalAccess;
    return (
      !a || (!a.expiresAt && a.branchId === c.branchId && a.identityHash === portalIdentity(c))
    );
  });
  if (!eligible.length) throw new AppError(403, "Portal access is disabled. Contact KMJ Optical.");
  return eligible;
}

type Profile = Awaited<ReturnType<typeof profiles>>[number];
async function accessFor(c: Profile) {
  if (c.portalAccess) return c.portalAccess;
  await enrollPortal(c.id, c.branchId, c.name, c.mobile!);
  const a = await prisma.portalAccess.findUnique({ where: { customerId: c.id } });
  if (!a || a.expiresAt || a.branchId !== c.branchId || a.identityHash !== portalIdentity(c))
    throw new AppError(403, "Portal access changed. Contact KMJ Optical.");
  return a;
}

export async function requestOtp(mobile: string, challenge: string) {
  const phone = normalizeToE164(mobile);
  if (!phone) throw new AppError(400, "Enter a valid mobile number.");
  const [first] = await profiles(phone);
  if (!(await otpEnabled()))
    throw new AppError(503, "WhatsApp sign-in is unavailable. Contact KMJ Optical.");
  const a = await accessFor(first);
  const code = randomInt(100000, 1000000).toString();
  const challengeHash = hash(challenge);
  // The browser holds the challenge. Neither the challenge nor code is logged.
  const claimed = await prisma.portalAccess.updateMany({
    where: {
      customerId: a.customerId,
      linkHash: a.linkHash,
      identityHash: a.identityHash,
      expiresAt: null,
      OR: [{ otpExpires: null }, { otpExpires: { lte: new Date(Date.now() + lifetime - 60000) } }],
    },
    data: {
      challengeHash,
      otpHash: hash([challenge, phone, code].join(".")),
      otpExpires: new Date(Date.now() + lifetime),
      otpFailures: 0,
    },
  });
  if (!claimed.count)
    throw new AppError(429, "Please wait a minute before requesting another code.");
  const key = "portal:" + challengeHash;
  let messageId: string | undefined;
  try {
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
    messageId = message.id;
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
    await prisma.portalAccess.updateMany({ where: { challengeHash }, data: clear });
    if (messageId)
      await prisma.whatsAppMessage.update({
        where: { id: messageId },
        data: {
          status: "failed",
          failedAt: new Date(),
          errorMessageSafe: "Could not confirm login code delivery. No automatic retry.",
        },
      });
    throw new AppError(502, "Could not send the WhatsApp code. Please try again.");
  }
}

const invalid = () => new AppError(401, "Invalid or expired code. Request a new code.");
function active(token: string) {
  return {
    challengeHash: hash(token),
    otpExpires: { gt: new Date() },
    expiresAt: null,
    otpFailures: { lt: 5 },
  };
}

export async function verifyOtp(challenge: string, code: string) {
  const grant = await prisma.portalAccess.findFirst({
    where: active(challenge),
    include: { customer: { select: { mobile: true } } },
  });
  const phone = normalizeToE164(grant?.customer.mobile);
  if (!grant || !phone) throw invalid();
  const otpHash = hash([challenge, phone, code].join("."));
  if (grant.otpHash !== otpHash) {
    await prisma.portalAccess.updateMany({
      where: active(challenge),
      data: { otpFailures: { increment: 1 } },
    });
    throw invalid();
  }
  const list = await profiles(phone);
  if (!list.some((c) => c.id === grant.customerId) || !(await otpEnabled())) throw invalid();
  // Rotate the challenge before revealing names. Only this one-use token can select a profile.
  const selection = newChallenge();
  const changed = await prisma.portalAccess.updateMany({
    where: { ...active(challenge), otpHash },
    data: {
      challengeHash: hash(selection),
      otpHash: hash("select." + selection + "." + phone),
      otpExpires: new Date(Date.now() + 120000),
      otpFailures: 0,
    },
  });
  if (!changed.count) throw invalid();
  return {
    selection,
    profiles: list.map((c) => ({ id: c.id, name: c.name, branch: c.branch.name })),
  };
}

export async function selectProfile(selection: string, customerId: string) {
  const grant = await prisma.portalAccess.findFirst({
    where: active(selection),
    include: { customer: { select: { mobile: true } } },
  });
  const phone = normalizeToE164(grant?.customer.mobile);
  if (!grant || !phone || grant.otpHash !== hash("select." + selection + "." + phone))
    throw invalid();
  const list = await profiles(phone);
  const target = list.find((c) => c.id === customerId);
  if (!target || !list.some((c) => c.id === grant.customerId) || !(await otpEnabled()))
    throw invalid();
  const access = await accessFor(target);
  const session = newChallenge();
  const sessionEnd = portalSessionEnd();
  await prisma.$transaction(async (tx) => {
    const consumed = await tx.portalAccess.updateMany({
      where: { ...active(selection), otpHash: grant.otpHash },
      data: clear,
    });
    if (!consumed.count) throw invalid();
    const updated = await tx.portalAccess.updateMany({
      where: {
        customerId,
        linkHash: access.linkHash,
        identityHash: portalIdentity(target),
        branchId: target.branchId,
        expiresAt: null,
        customer: {
          mobile: target.mobile,
          name: target.name,
          branchId: target.branchId,
          branch: { isActive: true },
        },
      },
      data: { sessionHash: hash(session), sessionEnd },
    });
    if (!updated.count) throw invalid();
  });
  return { session, sessionEnd };
}

export function portalSessionEnd(start = new Date()) {
  const end = new Date(start);
  end.setUTCMonth(start.getUTCMonth() + 4, 0);
  end.setUTCDate(Math.min(start.getUTCDate(), end.getUTCDate()));
  return end;
}
