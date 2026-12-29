import rateLimit from "express-rate-limit";
import { createRateLimitStore } from "../middleware/rateLimitStore";
import {
  portalIdentity as identity,
  normalizeName as normalize,
  newChallenge,
  portalSessionEnd,
  otpEnabled,
  requestOtp,
  verifyOtp,
} from "../whatsapp/portalOtp";
import { normalizeToE164 } from "../whatsapp/phone";
import { logger } from "../utils/logger";
import { orderNumber } from "../utils/orderNumber";
import { Router, type Request, type Response } from "express";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { Prisma, prisma } from "../db/prisma";
import { authenticate, requireRole } from "../middleware/auth";
import { branchScope } from "../middleware/branch";
import { asyncHandler as handle } from "../middleware/asyncHandler";
import { AppError } from "../middleware/errorHandler";
import { requireBranchId } from "../utils/scope";
import { ctx } from "../utils/requestContext";
import { istEndOfDay } from "../utils/date";
import { recordChange } from "../services/sync.service";
import { invalidateEntities } from "../middleware/cache";

const router = Router();

const enquiryFields = {
  id: true,
  message: true,
  reply: true,
  createdAt: true,
  repliedAt: true,
} as const;
const question = z.string().trim().min(1).max(1000);
const bannerImage = z
  .string()
  .max(180000)
  .regex(/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/)
  .refine((value) => {
    const bytes = Buffer.from(value.slice(23), "base64");
    if (bytes.length < 128 || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9) return false;
    // Accept only the 2:1 JPEG format produced by the banner editor.
    for (let pos = 2; pos + 9 < bytes.length;) {
      if (bytes[pos] !== 255) return false;
      const marker = bytes[pos + 1],
        length = bytes.readUInt16BE(pos + 2);
      if (length < 2 || pos + 2 + length > bytes.length) return false;
      if (marker === 0xc0 || marker === 0xc2)
        return bytes.readUInt16BE(pos + 5) === 480 && bytes.readUInt16BE(pos + 7) === 960;
      if (marker === 0xda) return false;
      pos += 2 + length;
    }
    return false;
  });

// Older records hold a single reading directly on each eye. Newer visits
// record distance, near and PC separately. Only expose optical measurements.
function readings(value: unknown) {
  const obj = z.record(z.string(), z.unknown()).safeParse(value);
  if (!obj.success) return {};
  const result: Record<string, Record<string, string | number>> = {};
  for (const kind of ["single", "dv", "nv", "pc"]) {
    const row = kind === "single" ? obj.data : obj.data[kind];
    if (!row || typeof row !== "object") continue;
    const fields: Record<string, string | number> = {};
    for (const field of ["sph", "cyl", "axis", "va", "add"]) {
      const v = (row as Record<string, unknown>)[field];
      if (typeof v === "number" || (typeof v === "string" && v.trim())) fields[field] = v;
    }
    if (Object.keys(fields).length) result[kind] = fields;
  }
  return result;
}

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const secret = () => randomBytes(32).toString("base64url");
const digits = (mobile: string | null) => (mobile || "").replace(/\D/g, "");
const denied = () =>
  new AppError(
    401,
    "Check your name, mobile digits and access code. Contact KMJ Optical if you need a replacement code."
  );
// Keep existing private invitations valid only through their original expiry.
// New reusable codes have 80 random bits and never appear in a URL.
const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
function issueCode() {
  return Array.from(randomBytes(16), (byte) => alphabet[byte & 31]).join("");
}
const key = z.union([
  z.string().regex(/^[\w-]{43}$/),
  z
    .string()
    .max(32)
    .transform((value) => value.replace(/[ -]/g, "").toUpperCase())
    .pipe(z.string().regex(/^[2-9A-HJ-NP-Z]{16}$/)),
]);
const unexpired = () => ({ OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] });
const contact = z
  .object({
    email: z.union([z.email().max(254), z.literal("")]),
    city: z.string().trim().max(100),
    address: z.string().trim().max(300),
  })
  .strict();
router.use((_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});

const otpLimit = (key: string, max: number, byPhone = false) =>
  rateLimit({
    windowMs: 15 * 60000,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    store: createRateLimitStore("rl:portal:" + key),
    ...(byPhone
      ? {
          keyGenerator: (req: Request) =>
            hash(
              normalizeToE164(
                typeof req.body?.mobile === "string" ? req.body.mobile.slice(0, 24) : ""
              ) || "invalid"
            ),
        }
      : {}),
    message: { message: "Too many attempts. Please wait 15 minutes or use a personal code." },
  });
router.get(
  "/otp",
  handle(async (_req, res) => {
    res.json({ enabled: await otpEnabled() });
  })
);
router.post(
  "/otp/request",
  otpLimit("request", 8),
  otpLimit("number", 3, true),
  handle(async (req, res) => {
    const { mobile, name } = z
      .object({
        mobile: z
          .string()
          .trim()
          .min(8)
          .max(24)
          .regex(/^[+0-9 ()-]+$/),
        name: z.string().trim().min(1).max(200),
      })
      .strict()
      .parse(req.body);
    const challenge = newChallenge();
    // Uniform response even for unknown customers, shared numbers and STOP.
    res.status(202).json({ challenge });
    void requestOtp(name, mobile, challenge).catch(() =>
      logger.warn("Portal code request could not be processed")
    );
  })
);
router.post(
  "/otp/verify",
  otpLimit("verify", 20),
  handle(async (req, res) => {
    const { challenge, code } = z
      .object({ challenge: z.string().regex(/^[\w-]{43}$/), code: z.string().regex(/^\d{6}$/) })
      .strict()
      .parse(req.body);
    sendSession(res, await verifyOtp(challenge, code));
  })
);

// These are opaque customer credentials. Never accept or issue staff JWTs here.
router.post(
  "/login",
  handle(async (req, res) => {
    const { link, name, pin } = z
      .object({ link: key, name: z.string().min(1).max(200), pin: z.string().regex(/^\d{4}$/) })
      .strict()
      .parse(req.body);
    const linkHash = hash(link);
    const active = { linkHash, ...unexpired(), failures: { lt: 5 } };
    const grant = await prisma.portalAccess.findFirst({
      where: active,
      include: {
        customer: {
          select: {
            name: true,
            mobile: true,
            branchId: true,
            branch: { select: { isActive: true } },
          },
        },
      },
    });
    if (!grant) throw denied();
    const c = grant.customer;
    if (
      !c.branch.isActive ||
      c.branchId !== grant.branchId ||
      identity(c) !== grant.identityHash ||
      normalize(name) !== normalize(c.name) ||
      digits(c.mobile).slice(-4) !== pin
    ) {
      await prisma.portalAccess.updateMany({ where: active, data: { failures: { increment: 1 } } });
      throw denied();
    }
    const session = secret();
    const sessionEnd = new Date(
      Math.min(grant.expiresAt?.getTime() ?? Infinity, portalSessionEnd().getTime())
    );
    const changed = await prisma.portalAccess.updateMany({
      where: active,
      data: { sessionHash: hash(session), sessionEnd, failures: 0 },
    });
    if (!changed.count) throw denied();
    sendSession(res, { session, sessionEnd });
  })
);

const cookieOptions = {
  path: "/api/portal",
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: process.env.NODE_ENV === "production" ? ("none" as const) : ("lax" as const),
};

function sendSession(res: Response, result: { session: string; sessionEnd: Date }) {
  res.cookie("kmj_portal", result.session, { ...cookieOptions, expires: result.sessionEnd });
  res.set("Cache-Control", "no-store").json(result);
}

router.get(
  "/session",
  handle(async (req, res) => {
    // Require a CORS preflight before accepting the cookie.
    const session =
      req.get("X-Portal-Restore") === "1"
        ? req.get("cookie")?.match(/(?:^|;\s*)kmj_portal=([\w-]{43})(?:;|$)/)?.[1]
        : undefined;
    if (!session) return res.json(null);
    const { sessionEnd } = await current(req, session);
    res.set("Cache-Control", "no-store").json({ session, sessionEnd });
  })
);

async function current(req: Request, restored?: string) {
  const token = restored ?? req.get("authorization")?.match(/^Bearer ([\w-]{43})$/)?.[1];
  const expired = new AppError(401, "Your session has ended. Please sign in again.");
  if (!token) throw expired;
  const sessionHash = hash(token);
  const access = await prisma.portalAccess.findFirst({
    where: { sessionHash, sessionEnd: { gt: new Date() }, ...unexpired() },
    include: {
      customer: {
        select: {
          name: true,
          mobile: true,
          email: true,
          city: true,
          address: true,
          branchId: true,
          branch: { select: { name: true, phone: true, address: true, isActive: true } },
        },
      },
    },
  });
  if (
    !access ||
    !access.customer.branch.isActive ||
    access.branchId !== access.customer.branchId ||
    access.identityHash !== identity(access.customer)
  )
    throw expired;
  return access;
}

router.post(
  "/logout",
  handle(async (req, res) => {
    res.clearCookie("kmj_portal", cookieOptions);
    const { sessionHash } = await current(req);
    await prisma.portalAccess.updateMany({
      where: { sessionHash },
      data: { sessionHash: null, sessionEnd: null },
    });
    res.json({ success: true });
  })
);
router.get(
  "/me",
  handle(async (req, res) => {
    const { branchId, customerId, customer } = await current(req);
    const { name, email, city, address, branch } = customer;
    const where = { branchId, customerId };
    const orderBy = [{ createdAt: "desc" as const }, { id: "desc" as const }];
    const [orders, bills, prescriptions, offer, enquiries, shopSettings] = await Promise.all([
      prisma.order.findMany({
        where,
        orderBy,
        take: 20,
        select: {
          status: true,
          id: true,
          deliveryDate: true,
          actualDeliveryDate: true,
          createdAt: true,
          frameBrand: true,
          lensBrand: true,
          quantity: true,
        },
      }),
      prisma.bill.findMany({
        where: { ...where, status: "Active" },
        orderBy,
        take: 20,
        select: {
          billNumber: true,
          createdAt: true,
          totalAmount: true,
          pendingAmount: true,
          items: { select: { description: true, quantity: true } },
        },
      }),
      prisma.prescription.findMany({
        where,
        orderBy,
        take: 10,
        select: { createdAt: true, rightEye: true, leftEye: true, pd: true },
      }),
      prisma.portalOffer.findFirst({
        where: { branchId, expiresAt: { gt: new Date() } },
        select: { title: true, message: true, expiresAt: true, banner: true },
      }),
      prisma.portalEnquiry.findMany({ where, orderBy, take: 20, select: enquiryFields }),
      prisma.settings.findUnique({
        where: { branchId },
        select: { shopPhone: true, shopAddress: true },
      }),
    ]);
    res.json({
      profile: { name, email, city, address },
      shop: {
        name: branch.name,
        phone: branch.phone.trim() || shopSettings?.shopPhone || "",
        address: branch.address.trim() || shopSettings?.shopAddress || "",
      },
      orders: orders.map(({ id, ...order }) => ({ ...order, orderNumber: orderNumber(id) })),
      bills,
      prescriptions: prescriptions.map((rx) => ({
        ...rx,
        rightEye: readings(rx.rightEye),
        leftEye: readings(rx.leftEye),
      })),
      offer,
      enquiries,
    });
  })
);
router.put(
  "/me",
  handle(async (req, res) => {
    const { branchId, customerId, customer } = await current(req);
    const data = contact.parse(req.body);
    const saved = await prisma.customer.updateMany({
      where: { id: customerId, branchId, name: customer.name, mobile: customer.mobile },
      data,
    });
    if (!saved.count) throw denied();
    await ctx.run({ branchId }, () =>
      Promise.all([
        invalidateEntities("customer"),
        recordChange(branchId, "customer", customerId, "upsert"),
      ])
    );
    res.json({ success: true });
  })
);

router.post(
  "/enquiries",
  handle(async (req, res) => {
    const { customerId, branchId } = await current(req);
    const { message } = z.object({ message: question }).strict().parse(req.body);
    try {
      const data = await prisma.portalEnquiry.create({
        data: { customerId, branchId, message },
        select: enquiryFields,
      });
      res.status(201).json(data);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")
        throw new AppError(
          409,
          "You already have a question waiting for a reply. Refresh to see it."
        );
      throw e;
    }
  })
);

router.use("/admin", authenticate, requireRole("owner"), branchScope, (_req, res, next) => {
  if (!ctx.getStore()?.branchId) {
    res.status(400).json({ success: false, message: "Select an active branch." });
    return;
  }
  next();
});
router.post(
  ["/admin/link/:id", "/admin/code/:id"],
  handle(async (req, res) => {
    const branchId = requireBranchId();
    const customerId = req.params.id;
    const c = await prisma.customer.findFirst({
      where: { branchId, id: customerId },
      select: { name: true, mobile: true },
    });
    if (!c || !normalize(c.name) || digits(c.mobile).length < 10)
      throw new AppError(400, "Check the customer name and mobile number before creating a link.");
    const reusable = req.path.startsWith("/admin/code/");
    const link = reusable ? issueCode() : secret();
    const data = {
      challengeHash: null,
      otpHash: null,
      otpExpires: null,
      otpFailures: 0,
      linkHash: hash(link),
      branchId,
      identityHash: identity(c),
      expiresAt: reusable ? null : new Date(Date.now() + 7 * 86400000),
      failures: 0,
      sessionHash: null,
      sessionEnd: null,
    };
    await prisma.portalAccess.upsert({
      where: { customerId },
      create: { customerId, ...data },
      update: data,
    });
    res.json({
      success: true,
      data: reusable ? { code: link.match(/.{4}/g)?.join("-") } : { link },
    });
  })
);
router.delete(
  ["/admin/link/:id", "/admin/code/:id"],
  handle(async (req, res) => {
    const customerId = req.params.id,
      branchId = requireBranchId();
    const customer = await prisma.customer.findFirst({
      where: { id: customerId, branchId },
      select: { id: true },
    });
    if (!customer) throw new AppError(404, "Customer not found");
    const blocked = {
      branchId,
      identityHash: "revoked",
      linkHash: hash(secret()),
      sessionHash: null,
      sessionEnd: null,
      challengeHash: null,
      otpHash: null,
      otpExpires: null,
      expiresAt: new Date(0),
    };
    await prisma.portalAccess.upsert({
      where: { customerId },
      create: { customerId, ...blocked },
      update: blocked,
    });
    res.json({ success: true });
  })
);
router.get(
  "/admin/offer",
  handle(async (_req, res) => {
    const data = await prisma.portalOffer.findUnique({ where: { branchId: requireBranchId() } });
    res.json({ success: true, data });
  })
);
router.put(
  "/admin/offer",
  handle(async (req, res) => {
    const branchId = requireBranchId();
    const { title, message, end, banner } = z
      .object({
        title: z.string().trim().min(1).max(90),
        message: z.string().trim().min(1).max(500),
        end: z.iso.date(),
        banner: bannerImage.nullable().optional(),
      })
      .strict()
      .parse(req.body);
    const expiresAt = istEndOfDay(end);
    if (expiresAt <= new Date()) throw new AppError(400, "Choose today or a future end date.");
    const data = { title, message, expiresAt, banner };
    await prisma.portalOffer.upsert({
      where: { branchId },
      create: { branchId, ...data },
      update: data,
    });
    res.json({ success: true });
  })
);
router.delete(
  "/admin/offer",
  handle(async (_req, res) => {
    await prisma.portalOffer.deleteMany({ where: { branchId: requireBranchId() } });
    res.json({ success: true });
  })
);
router.get(
  "/admin/enquiries",
  handle(async (req, res) => {
    const branchId = requireBranchId();
    const { page, filter } = z
      .object({
        page: z.coerce.number().int().positive().max(100000).default(1),
        filter: z.enum(["open", "answered"]).default("open"),
      })
      .parse(req.query);
    const rows = await prisma.portalEnquiry.findMany({
      where: {
        branchId,
        customer: { branchId },
        repliedAt: filter === "open" ? null : { not: null },
      },
      orderBy:
        filter === "open"
          ? [{ createdAt: "asc" }, { id: "asc" }]
          : [{ repliedAt: "desc" }, { id: "desc" }],
      select: { ...enquiryFields, customer: { select: { name: true, id: true } } },
      take: 11,
      skip: (page - 1) * 10,
    });
    res.json({ success: true, data: { rows: rows.slice(0, 10), more: rows.length > 10 } });
  })
);
router.put(
  "/admin/enquiries/:id",
  handle(async (req, res) => {
    const branchId = requireBranchId();
    const { reply } = z.object({ reply: question }).strict().parse(req.body);
    const result = await prisma.portalEnquiry.updateMany({
      where: { branchId, customer: { branchId }, id: req.params.id, repliedAt: null },
      data: { reply, repliedAt: new Date() },
    });
    if (!result.count)
      throw new AppError(409, "This question is no longer open. Refresh the inbox.");
    res.json({ success: true });
  })
);
export default router;
