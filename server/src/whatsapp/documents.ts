import { z } from "zod";
import { prisma } from "../db/prisma";
import { AppError } from "../middleware/errorHandler";
import { formatISTDate } from "../utils/date";
import { prescriptionRows } from "../utils/prescriptionPdf";
import { getWhatsAppConfig } from "./config";
import { getConfigBranchId } from "./configBranch";
import { getSendGate } from "./settings";
import { checkEligibility } from "./consent";
import { normalizeToE164 } from "./phone";
import { verifyTemplateApproval } from "./templateApproval";
import { enqueueEvent } from "./events";
import { requestWhatsAppWorkerTick } from "./wake";
import plans from "./portalTemplates.json";

const confirmation = z
  .object({
    customerId: z.string().min(1),
    phone: z.string().min(1),
    version: z.string().min(1),
  })
  .strict();

export async function documentPreview(branchId: string, kind: string, id: string) {
  const where = { id, branchId };
  const customer = { select: { name: true, mobile: true, branchId: true } };
  const bill =
    kind === "bill" ? await prisma.bill.findFirst({ where, include: { customer } }) : null;
  const rx =
    kind === "rx"
      ? await prisma.prescription.findFirst({
          where,
          include: {
            customer,
            visit: { select: { visitDate: true, customerId: true, branchId: true } },
          },
        })
      : null;
  const record = bill ?? rx;
  if (
    !record ||
    record.customer.branchId !== branchId ||
    (rx?.visit && (rx.visit.branchId !== branchId || rx.visit.customerId !== rx.customerId))
  )
    throw new AppError(404, "Document unavailable.");
  if (bill && bill.status !== "Active") throw new AppError(409, "Cancelled bills cannot be sent.");
  if (rx && !prescriptionRows(rx).length)
    throw new AppError(409, "No prescription readings recorded.");
  const eventType = bill ? ("INVOICE_GENERATED" as const) : ("PRESCRIPTION_DOCUMENT" as const);
  const phone = normalizeToE164(record.customer.mobile);
  const preview = {
    customerId: record.customerId,
    name: record.customer.name,
    phone,
    version: record.updatedAt.toISOString(),
    label: bill ? bill.billNumber : formatISTDate(rx?.visit?.visitDate || record.createdAt),
    eventType,
  };
  if (!phone) return { ...preview, blocked: "Add a valid mobile number to this customer first." };
  if (getWhatsAppConfig().provider !== "meta")
    return {
      ...preview,
      blocked: "Meta WhatsApp is off in this environment. No message will be sent.",
    };
  const gate = await getSendGate(branchId);
  if (!gate.allowed)
    return { ...preview, blocked: "WhatsApp sending is paused. Check WhatsApp settings." };
  const plan = plans[eventType];
  const template = await prisma.whatsAppTemplate.findFirst({
    where: {
      branchId: await getConfigBranchId(),
      eventKey: eventType,
      localStatus: "approved_confirmed",
      headerType: "document",
      category: "utility",
      languageCode: "en",
      metaTemplateName: plan.name,
    },
  });
  if (!template)
    return {
      ...preview,
      blocked: "Verify " + plan.name + " in WhatsApp Templates after Meta approval.",
    };
  return { ...preview, templateId: template.id, blocked: null };
}

export async function sendDocument(branchId: string, kind: string, id: string, input: unknown) {
  const parsed = confirmation.safeParse(input);
  if (!parsed.success) throw new AppError(400, "Confirm the document and recipient first.");
  const doc = await documentPreview(branchId, kind, id);
  if (doc.blocked !== null) throw new AppError(409, doc.blocked);
  const { phone, customerId, version } = parsed.data;
  if (doc.phone !== phone || doc.customerId !== customerId || doc.version !== version)
    throw new AppError(409, "Document or recipient changed. Reopen the preview.");
  const eligibility = await checkEligibility(branchId, customerId, "transactional");
  if (!eligibility.eligible || eligibility.phoneE164 !== phone)
    throw new AppError(403, "WhatsApp updates are not enabled for this number.");
  const plan = plans[doc.eventType];
  await verifyTemplateApproval(plan.name, "en", "utility", "document", plan.samples.length);
  const pending = await prisma.whatsAppOutbox.findFirst({
    where: {
      branchId,
      customerId,
      eventType: doc.eventType,
      entityId: id,
      status: { in: ["pending", "processing"] },
    },
    select: { id: true },
  });
  if (pending) throw new AppError(409, "This document is already queued. Check WhatsApp logs.");
  const result = await enqueueEvent({
    branchId,
    customerId,
    eventType: doc.eventType,
    entityType: kind === "bill" ? "invoice" : "prescription",
    entityId: id,
    eventVersion: "manual:" + version + ":" + Math.floor(Date.now() / 60000),
    payload: { manualDocument: true, phone, version, language: "en", templateId: doc.templateId },
  });
  if (!result.created)
    throw new AppError(409, "Already requested this minute. Check WhatsApp logs.");
  requestWhatsAppWorkerTick("wake:event");
  return { queued: true };
}
