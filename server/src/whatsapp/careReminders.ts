import { z } from "zod";
import { prisma } from "../db/prisma";
import { AppError } from "../middleware/errorHandler";
import { istDateKey } from "../utils/date";
import { getWhatsAppConfig } from "./config";
import { getConfigBranchId } from "./configBranch";
import { checkEligibility } from "./consent";
import { enqueueEvent } from "./events";
import { getSendGate } from "./settings";
import { careEvents } from "./types";
import { normalizeToE164 } from "./phone";
import { requestWhatsAppWorkerTick } from "./wake";
import { verifyTemplateApproval } from "./templateApproval";
import english from "./portalTemplates.json";
import hindi from "./remindersHi.json";

const requestSchema = z
  .object({
    eventKey: z.enum(careEvents),
    language: z.enum(["en", "hi"]),
    phone: z.string().max(18),
  })
  .strict();

export async function getCareReminderOptions(branchId: string, customerId: string) {
  const customer = await prisma.customer.findFirst({
    where: { branchId, id: customerId },
    select: { name: true, mobile: true },
  });
  if (!customer) throw new AppError(404, "Customer not found");
  const phone = normalizeToE164(customer.mobile);
  const configId = await getConfigBranchId();
  const where = { branchId: configId, eventKey: { in: [...careEvents] } };
  const [templates, triggers, gate] = await Promise.all([
    prisma.whatsAppTemplate.findMany({ where }),
    prisma.whatsAppTrigger.findMany({ where: { ...where, enabled: true } }),
    getWhatsAppConfig().provider === "meta"
      ? getSendGate(branchId, true)
      : { allowed: false, reason: "provider_not_configured" },
  ]);
  const options = careEvents.flatMap((eventKey) =>
    (["en", "hi"] as const).map((language) => {
      const plan = (language === "hi" ? hindi : english)[eventKey];
      const template = templates.find(
        (t) =>
          t.eventKey === eventKey &&
          t.languageCode === language &&
          t.metaTemplateName === plan.name &&
          t.category === "marketing"
      );
      const enabled = triggers.some((t) => t.eventKey === eventKey);
      const blocked =
        template?.localStatus !== "approved_confirmed"
          ? "unverified"
          : !enabled
            ? "disabled"
            : !gate.allowed
              ? gate.reason || "paused"
              : null;
      return {
        eventKey,
        language,
        templateId: template?.id,
        blocked,
        header: plan.header,
        body: plan.body.replace("{{1}}", () => customer.name),
        footer: plan.footer,
        button: plan.button,
      };
    })
  );
  return { name: customer.name, phone, options };
}

export async function sendCareReminder(branchId: string, customerId: string, input: unknown) {
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) throw new AppError(400, "Select a valid reminder and language.");
  const { eventKey, language, phone } = parsed.data;
  const data = await getCareReminderOptions(branchId, customerId);
  const option = data.options.find((o) => o.eventKey === eventKey && o.language === language);
  if (!data.phone || data.phone !== phone)
    throw new AppError(409, "The mobile number changed. Reopen the reminder.");
  if (!option?.templateId || option.blocked)
    throw new AppError(409, "Verify and enable this reminder in WhatsApp settings first.");
  const eligibility = await checkEligibility(branchId, customerId, "marketing");
  if (!eligibility.eligible || eligibility.phoneE164 !== phone)
    throw new AppError(
      403,
      "This customer has not opted in to marketing reminders or has opted out."
    );
  await verifyTemplateApproval(english[eventKey].name, language, "marketing", "none", 1);
  const result = await enqueueEvent({
    branchId,
    customerId,
    eventType: eventKey,
    entityType: "customer",
    entityId: customerId,
    eventVersion: istDateKey(new Date()),
    payload: { phone, language, templateId: option.templateId },
  });
  if (!result.created)
    throw new AppError(409, "This reminder was already requested today. Check WhatsApp logs.");
  requestWhatsAppWorkerTick("wake:event");
  return { queued: true };
}
