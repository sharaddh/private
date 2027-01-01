import { z } from "zod";
import { prisma } from "../db/prisma";
import { AppError } from "../middleware/errorHandler";
import { deliveredBalance } from "../services/deliveredBalance";
import { istDateKey, istStartOfDay } from "../utils/date";
import { getWhatsAppConfig } from "./config";
import { getConfigBranchId } from "./configBranch";
import { checkEligibility } from "./consent";
import { enqueueEvent } from "./events";
import { normalizeToE164 } from "./phone";
import { getSendGate } from "./settings";
import { verifyTemplateApproval } from "./templateApproval";
import { requestWhatsAppWorkerTick } from "./wake";
import plans from "./portalTemplates.json";

const eventType = "PAYMENT_BALANCE_DUE";
const plan = plans[eventType];
const confirm = z
  .object({
    customerId: z.string().min(1),
    phone: z.string().min(1),
    version: z.string().min(1),
    amount: z.number().positive(),
  })
  .strict();

export async function balancePreview(branchId: string, id: string) {
  const bill = await prisma.bill.findFirst({
    where: { ...deliveredBalance(branchId), id },
    select: {
      customerId: true,
      pendingAmount: true,
      billNumber: true,
      updatedAt: true,
      customer: { select: { mobile: true, name: true } },
      order: { select: { customerId: true } },
      visit: { select: { customerId: true } },
    },
  });
  if (!bill || (bill.order ?? bill.visit)?.customerId !== bill.customerId)
    throw new AppError(409, "No unpaid delivered order found. Refresh the dashboard.");
  const phone = normalizeToE164(bill.customer.mobile);
  const preview = {
    customerId: bill.customerId,
    phone,
    name: bill.customer.name,
    amount: bill.pendingAmount,
    billNumber: bill.billNumber,
    version: bill.updatedAt.toISOString(),
  };
  const blocked = (reason: string) => ({ ...preview, blocked: reason, templateId: null });
  if (!phone) return blocked("Add a valid customer phone number first.");
  const recent = await prisma.whatsAppOutbox.findFirst({
    where: {
      branchId,
      entityId: id,
      eventType,
      OR: [
        { createdAt: { gte: istStartOfDay(istDateKey(new Date())) } },
        { status: { in: ["pending", "processing"] } },
      ],
    },
    select: { id: true },
  });
  if (recent)
    return blocked("A reminder is pending or was requested today. Check WhatsApp messages.");
  if (getWhatsAppConfig().provider !== "meta" || !(await getSendGate(branchId)).allowed)
    return blocked("Meta WhatsApp sending is off. Check WhatsApp settings.");
  const template = await prisma.whatsAppTemplate.findFirst({
    where: {
      branchId: await getConfigBranchId(),
      eventKey: eventType,
      category: "utility",
      languageCode: "en",
      metaTemplateName: plan.name,
      headerType: "none",
      localStatus: "approved_confirmed",
      bodyParamCount: 3,
    },
    select: { id: true },
  });
  if (!template)
    return blocked("Verify kmj_payment_reminder in WhatsApp Templates after Meta approval.");
  const eligible = await checkEligibility(branchId, bill.customerId, "transactional");
  if (!eligible.eligible || eligible.phoneE164 !== phone)
    return blocked("This number is not eligible for WhatsApp payment updates.");
  return { ...preview, templateId: template.id, blocked: null };
}

export async function sendBalanceReminder(branchId: string, id: string, input: unknown) {
  const parsed = confirm.safeParse(input);
  if (!parsed.success) throw new AppError(400, "Confirm the customer and balance first.");
  const data = await balancePreview(branchId, id);
  if (data.blocked || !data.templateId)
    throw new AppError(409, data.blocked || "Template unavailable.");
  const expected = parsed.data;
  if (
    expected.phone !== data.phone ||
    expected.customerId !== data.customerId ||
    expected.amount !== data.amount ||
    expected.version !== data.version
  )
    throw new AppError(409, "The bill or recipient changed. Reopen the reminder.");
  await verifyTemplateApproval(plan.name, "en", "utility", "none", 3);
  const result = await enqueueEvent({
    branchId,
    customerId: data.customerId,
    entityType: "invoice",
    entityId: id,
    eventType,
    eventVersion: "balance:" + istDateKey(new Date()),
    payload: {
      manualBalance: true,
      billId: id,
      phone: data.phone,
      language: "en",
      templateId: data.templateId,
      version: data.version,
      amount: data.amount,
    },
  });
  if (!result.created) throw new AppError(409, "A reminder was already requested today.");
  requestWhatsAppWorkerTick("wake:event");
  return { queued: true };
}
