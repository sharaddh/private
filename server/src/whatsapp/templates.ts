import hindi from "./remindersHi.json";
import { isCareEvent } from "./types";
import plans from "./portalTemplates.json";
import { verifyTemplateApproval } from "./templateApproval";
import { prisma } from "../db/prisma";
import { AppError } from "../middleware/errorHandler";
import { getConfigBranchId } from "./configBranch";
import {
  WHATSAPP_EVENTS,
  getEventDefinition,
  type WhatsAppCategory,
  type WhatsAppTemplateParameterMapping,
} from "./types";
import type { Prisma } from "@prisma/client";

export const TEMPLATE_STATUSES = [
  "unconfigured",
  "configured",
  "awaiting_external_confirmation",
  "approved_confirmed",
  "rejected",
] as const;

export class TemplateMappingError extends Error {
  readonly reason: string;
  constructor(message: string, reason: string) {
    super(message);
    this.name = "TemplateMappingError";
    this.reason = reason;
  }
}

export function parseParameterMap(value: unknown): WhatsAppTemplateParameterMapping[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const record = item as Record<string, unknown>;
      const key = String(record.key || "").trim();
      const source = String(record.source || "").trim();
      return key && source ? { key, source } : null;
    })
    .filter(Boolean) as WhatsAppTemplateParameterMapping[];
}

export async function ensureWhatsAppDefaults(_branchId?: string) {
  const branchId = await getConfigBranchId();
  await prisma.whatsAppSetting.upsert({
    where: { branchId },
    create: { branchId },
    update: {},
  });

  await prisma.whatsAppTemplate.createMany({
    data: WHATSAPP_EVENTS.flatMap((event) =>
      (isCareEvent(event.key) ? ["en", "hi"] : ["en"]).map((languageCode) => ({
        branchId,
        eventKey: event.key,
        metaTemplateName: event.defaultTemplateName,
        languageCode,
        category: event.category,
        localStatus: "unconfigured",
        headerType: event.headerType,
        bodyParamCount: event.parameters.length,
        parameterMap: event.parameters.map((param) => ({ key: param.key, source: param.key })),
      }))
    ),
    skipDuplicates: true,
  });

  const templates = await prisma.whatsAppTemplate.findMany({
    where: { branchId, languageCode: "en" },
    select: { id: true, eventKey: true, category: true },
  });
  const byEvent = new Map(templates.map((template) => [template.eventKey, template]));

  await prisma.whatsAppTrigger.createMany({
    data: WHATSAPP_EVENTS.filter(
      (event) => !event.campaignOnly && event.key !== "PRESCRIPTION_DOCUMENT"
    ).map((event) => {
      const template = byEvent.get(event.key);
      return {
        branchId,
        eventKey: event.key,
        category: event.category,
        enabled: false,
        templateId: template?.id,
      };
    }),
    skipDuplicates: true,
  });

  const reminderTemplate = byEvent.get("PAYMENT_BALANCE_DUE");
  for (const [name, days] of [
    ["7-day payment reminder", 7],
    ["14-day payment reminder", 14],
  ] as const) {
    await prisma.whatsAppReminderRule.upsert({
      where: { branchId_name: { branchId, name } },
      create: {
        branchId,
        name,
        enabled: false,
        daysAfterBill: days,
        templateId: reminderTemplate?.id,
      },
      update: {},
    });
  }
}

export async function listTemplates(_branchId?: string) {
  const branchId = await getConfigBranchId();
  await ensureWhatsAppDefaults(branchId);
  const templates = await prisma.whatsAppTemplate.findMany({
    where: { branchId },
    orderBy: [{ category: "asc" }, { eventKey: "asc" }],
  });
  return templates.map((template) => {
    const ev = getEventDefinition(template.eventKey);
    if (!ev) return template;
    const plan =
      template.languageCode === "en"
        ? plans[ev.key]
        : template.languageCode === "hi" && isCareEvent(ev.key)
          ? hindi[ev.key]
          : null;
    if (!plan) return template;
    return {
      ...template,
      proposal: {
        ...plan,
        description: ev.description,
        fields: ev.parameters.map((p) => p.key),
      },
    };
  });
}

export async function listTriggers(_branchId?: string) {
  const branchId = await getConfigBranchId();
  await ensureWhatsAppDefaults(branchId);
  return prisma.whatsAppTrigger.findMany({
    where: { branchId },
    include: { template: true },
    orderBy: { eventKey: "asc" },
  });
}

interface TemplateInput {
  metaTemplateName?: string;
  languageCode?: string;
  category?: WhatsAppCategory;
  localStatus?: string;
  headerType?: "none" | "document" | "text";
  bodyParamCount?: number;
  parameterMap?: WhatsAppTemplateParameterMapping[];
  notes?: string | null;
  mappedBy?: string;
}

function validatePlan(
  eventKey: string,
  name: string,
  language: string,
  params: WhatsAppTemplateParameterMapping[]
) {
  if (
    isCareEvent(eventKey) &&
    (plans[eventKey].name !== name ||
      !["en", "hi"].includes(language) ||
      params.length !== 1 ||
      params[0].source !== "customer_name")
  )
    throw new AppError(400, "Use the matching KMJ reminder template and customer name.");
  if (eventKey === "ORDER_CREATED" && name === "kmj_order_confirmation")
    throw new AppError(400, "Use a draft template for order creation.");
  const entry = Object.entries(plans).find(([, p]) => p.name === name);
  if (!entry || language !== "en") return;
  const fields = getEventDefinition(eventKey)?.parameters;
  if (
    entry[0] !== eventKey ||
    !fields ||
    fields.length !== params.length ||
    fields.some((p, i) => p.key !== params[i].source)
  )
    throw new AppError(400, "Use the fields in the suggested order for this KMJ template.");
}
export async function createTemplate(
  _branchId: string,
  input: TemplateInput & { eventKey: string; metaTemplateName: string }
) {
  const branchId = await getConfigBranchId();
  const event = getEventDefinition(input.eventKey);
  if (!event) throw new AppError(400, "Unknown WhatsApp event");
  const languageCode = (input.languageCode || "en").trim();
  const metaTemplateName = input.metaTemplateName.trim();
  if (!languageCode || !metaTemplateName) {
    throw new AppError(400, "Meta template name and language code are required");
  }
  const category = input.category || event.category;
  if (category !== "utility" && category !== "marketing") {
    throw new AppError(400, "Category must be utility or marketing");
  }
  if (category !== event.category) {
    throw new AppError(400, "Select a category matching this event");
  }
  const parameterMap =
    input.parameterMap !== undefined
      ? parseParameterMap(input.parameterMap)
      : event.parameters.map((parameter) => ({
          key: parameter.key,
          source: parameter.key,
        }));
  const bodyParamCount = Math.max(0, Number(input.bodyParamCount ?? parameterMap.length));
  if (parameterMap.length !== bodyParamCount) {
    throw new AppError(400, "Parameter mapping count must match the body parameter count");
  }
  const status = input.localStatus || "unconfigured";
  if (!(TEMPLATE_STATUSES as readonly string[]).includes(status)) {
    throw new AppError(400, "Invalid template status");
  }
  if (status === "approved_confirmed") {
    if ((input.headerType || event.headerType) !== event.headerType)
      throw new AppError(400, "Header type must match this event.");
    validatePlan(event.key, metaTemplateName, languageCode, parameterMap);
    await verifyTemplateApproval(
      metaTemplateName,
      languageCode,
      category,
      event.headerType,
      bodyParamCount
    );
  }
  try {
    return await prisma.whatsAppTemplate.create({
      data: {
        branchId,
        eventKey: event.key,
        metaTemplateName,
        languageCode,
        category,
        localStatus: status,
        headerType: input.headerType || event.headerType,
        bodyParamCount,
        parameterMap: parameterMap as Prisma.InputJsonValue,
        notes: input.notes || null,
        mappedBy: input.mappedBy,
        mappedAt: status === "approved_confirmed" ? new Date() : null,
      },
    });
  } catch (err) {
    if (err && typeof err === "object" && (err as { code?: string }).code === "P2002") {
      throw new AppError(409, "A mapping already exists for this event and language");
    }
    throw err;
  }
}

export async function updateTemplate(_branchId: string, id: string, input: TemplateInput) {
  const branchId = await getConfigBranchId();
  const existing = await prisma.whatsAppTemplate.findFirst({ where: { id, branchId } });
  if (!existing) throw new AppError(404, "Template mapping not found");

  const event = getEventDefinition(existing.eventKey);
  const status = input.localStatus || existing.localStatus;
  if (!(TEMPLATE_STATUSES as readonly string[]).includes(status)) {
    throw new AppError(400, "Invalid template status");
  }
  const languageCode = (input.languageCode || existing.languageCode).trim();
  if (!languageCode) throw new AppError(400, "Language code is required");
  const templateName = (input.metaTemplateName || existing.metaTemplateName).trim();
  if (!templateName) throw new AppError(400, "Meta template name is required");

  const parameterMap =
    input.parameterMap !== undefined
      ? parseParameterMap(input.parameterMap)
      : parseParameterMap(existing.parameterMap);
  const bodyParamCount = Math.max(0, Number(input.bodyParamCount ?? existing.bodyParamCount));
  if (parameterMap.length !== bodyParamCount) {
    throw new AppError(400, "Parameter mapping count must match the body parameter count");
  }
  const category = input.category || (existing.category as WhatsAppCategory);
  if (category !== "utility" && category !== "marketing") {
    throw new AppError(400, "Category must be utility or marketing");
  }
  if (event && category !== event.category) {
    throw new AppError(400, "Select a category matching this event");
  }

  const approved = status === "approved_confirmed";
  if (approved) {
    if (!event || (input.headerType || existing.headerType) !== event.headerType)
      throw new AppError(400, "Header type must match this event.");
    validatePlan(event.key, templateName, languageCode, parameterMap);
    await verifyTemplateApproval(
      templateName,
      languageCode,
      category,
      event.headerType,
      bodyParamCount
    );
  }
  return prisma.whatsAppTemplate.update({
    where: { id },
    data: {
      metaTemplateName: templateName,
      languageCode,
      category,
      localStatus: status,
      headerType: input.headerType || existing.headerType,
      bodyParamCount,
      parameterMap: parameterMap as Prisma.InputJsonValue,
      notes: input.notes !== undefined ? input.notes : existing.notes,
      mappedAt: approved ? new Date() : existing.mappedAt,
    },
  });
}

interface TriggerInput {
  enabled?: boolean;
  templateId?: string | null;
  category?: WhatsAppCategory;
  conditions?: Record<string, unknown>;
  updatedBy?: string;
}

export async function updateTrigger(_branchId: string, id: string, input: TriggerInput) {
  const branchId = await getConfigBranchId();
  const existing = await prisma.whatsAppTrigger.findFirst({
    where: { id, branchId },
    include: { template: true },
  });
  if (!existing) throw new AppError(404, "Trigger not found");

  let templateId = input.templateId !== undefined ? input.templateId : existing.templateId;
  if (templateId) {
    const template = await prisma.whatsAppTemplate.findFirst({
      where: { id: templateId, branchId },
    });
    if (!template) throw new AppError(400, "Template mapping not found");
    if (template.eventKey !== existing.eventKey) {
      throw new AppError(400, "Template event does not match this trigger");
    }
    if ((input.enabled ?? existing.enabled) && template.localStatus !== "approved_confirmed") {
      throw new AppError(400, "Confirm the Meta template as approved before enabling this trigger");
    }
    templateId = template.id;
  } else if (input.enabled ?? existing.enabled) {
    throw new AppError(400, "Select an approved template before enabling this trigger");
  }

  const category = input.category || (existing.category as WhatsAppCategory);
  if (category !== "utility" && category !== "marketing") {
    throw new AppError(400, "Category must be utility or marketing");
  }

  return prisma.whatsAppTrigger.update({
    where: { id },
    data: {
      enabled: input.enabled ?? existing.enabled,
      templateId,
      category,
      conditions: (input.conditions ?? existing.conditions) as any,
      updatedBy: input.updatedBy,
    },
  });
}

export async function getApprovedTemplateForEvent(
  _branchId: string,
  eventKey: string,
  languageCode = "en",
  templateId?: string | null
) {
  const branchId = await getConfigBranchId();
  const template = templateId
    ? await prisma.whatsAppTemplate.findFirst({
        where: { id: templateId, branchId },
      })
    : await prisma.whatsAppTemplate.findFirst({
        where: { branchId, eventKey, languageCode },
      });
  if (!template) throw new TemplateMappingError("Template mapping is missing", "missing_template");
  if (
    template.eventKey !== eventKey ||
    template.category !== getEventDefinition(eventKey)?.category
  ) {
    throw new TemplateMappingError(
      "Template event does not match this notification",
      "template_event_mismatch"
    );
  }
  if (
    eventKey === "ORDER_CREATED" &&
    ["kmj_order_confirmation", plans.ORDER_CONFIRMED.name].includes(template.metaTemplateName)
  )
    throw new TemplateMappingError(
      "A draft cannot use an order confirmation",
      "template_event_mismatch"
    );
  if (template.localStatus !== "approved_confirmed") {
    throw new TemplateMappingError(
      "Template is not confirmed approved in Meta",
      "template_not_approved"
    );
  }
  return template;
}

export function resolveTemplateParameters(
  template: { parameterMap: unknown; bodyParamCount: number },
  context: Record<string, string | number | null | undefined>
): string[] {
  const mapping = parseParameterMap(template.parameterMap);
  if (mapping.length !== template.bodyParamCount) {
    throw new TemplateMappingError(
      "Template parameter mapping is incomplete",
      "invalid_parameter_map"
    );
  }
  return mapping.map((parameter) => {
    const raw = context[parameter.source];
    const value = raw === undefined || raw === null ? "" : String(raw).trim();
    if (!value) {
      throw new TemplateMappingError(
        `Missing template value for "${parameter.key}"`,
        `missing_value:${parameter.source}`
      );
    }
    if (value.length > 900) {
      throw new TemplateMappingError(
        `Template value for "${parameter.key}" is too long`,
        `value_too_long:${parameter.source}`
      );
    }
    return value.replace(/[\r\n]+/g, " ");
  });
}

export function renderTemplatePreview(
  template: { parameterMap: unknown; bodyParamCount: number },
  context: Record<string, string | number | null | undefined>
): Array<{ key: string; value: string }> {
  return parseParameterMap(template.parameterMap).map((parameter, index) => ({
    key: parameter.key || `parameter_${index + 1}`,
    value: String(context[parameter.source] ?? `[${parameter.key}]`),
  }));
}
