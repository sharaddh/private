import { istDateKey } from "../utils/date";
import { AppError } from "../middleware/errorHandler";
import { prisma } from "../db/prisma";
import { logger } from "../utils/logger";
import { getConfigBranchId } from "./configBranch";
import { enqueueEvent } from "./events";

export async function scheduleRemindersForBill(branchId: string, billId: string) {
  const bill = await prisma.bill.findFirst({
    where: { id: billId, branchId },
    select: {
      id: true,
      customerId: true,
      pendingAmount: true,
      status: true,
      createdAt: true,
    },
  });
  if (!bill || bill.status !== "Active" || bill.pendingAmount <= 0) return 0;

  const configBranchId = await getConfigBranchId();
  const rules = await prisma.whatsAppReminderRule.findMany({
    where: { branchId: configBranchId, enabled: true },
    select: { id: true, daysAfterBill: true },
  });
  let created = 0;
  for (const rule of rules) {
    const dueAt = new Date(bill.createdAt.getTime() + rule.daysAfterBill * 86400000);
    try {
      await prisma.whatsAppReminder.create({
        data: {
          branchId,
          ruleId: rule.id,
          billId: bill.id,
          customerId: bill.customerId,
          dueAt,
          status: "pending",
        },
      });
      created += 1;
    } catch (err) {
      if (!(err && typeof err === "object" && (err as { code?: string }).code === "P2002")) {
        throw err;
      }
    }
  }
  return created;
}

export async function cancelRemindersForBill(billId: string, reason = "bill_settled_or_cancelled") {
  return prisma.whatsAppReminder
    .updateMany({
      where: { billId, status: "pending" },
      data: { status: "cancelled" },
      // Keep the skip reason on the outbox, not the reminder row, to avoid an
      // unplanned schema migration. The cancellation reason is logged for audit.
    })
    .then((result) => {
      if (result.count > 0) {
        logger.info("Cancelled pending WhatsApp reminders", {
          billId,
          reason,
          count: result.count,
        });
      }
      return result.count;
    });
}

export async function processDueReminders(limit = 20): Promise<number> {
  const due = await prisma.whatsAppReminder.findMany({
    where: { status: "pending", dueAt: { lte: new Date() } },
    include: {
      rule: { include: { template: true } },
      bill: {
        select: {
          id: true,
          branchId: true,
          customerId: true,
          billNumber: true,
          pendingAmount: true,
          status: true,
        },
      },
    },
    orderBy: { dueAt: "asc" },
    take: limit,
  });

  let queued = 0;
  for (const reminder of due) {
    const claimed = await prisma.whatsAppReminder.updateMany({
      where: { id: reminder.id, status: "pending" },
      data: { status: "queued" },
    });
    if (claimed.count !== 1) continue;

    if (!reminder.rule.enabled) {
      await prisma.whatsAppReminder.update({
        where: { id: reminder.id },
        data: { status: "skipped" },
      });
      continue;
    }
    if (
      reminder.bill.status !== "Active" ||
      reminder.bill.pendingAmount <= 0 ||
      reminder.bill.branchId !== reminder.branchId
    ) {
      await prisma.whatsAppReminder.update({
        where: { id: reminder.id },
        data: { status: "skipped" },
      });
      continue;
    }
    if (!reminder.rule.template || reminder.rule.template.localStatus !== "approved_confirmed") {
      await prisma.whatsAppReminder.update({
        where: { id: reminder.id },
        data: { status: "skipped" },
      });
      logger.warn("Reminder skipped because template is not approved", {
        reminderId: reminder.id,
        ruleId: reminder.ruleId,
      });
      continue;
    }

    try {
      const outbox = await enqueueEvent({
        eventType: "PAYMENT_BALANCE_DUE",
        entityType: "invoice",
        entityId: reminder.billId,
        customerId: reminder.customerId,
        branchId: reminder.branchId,
        eventVersion: "balance:" + istDateKey(new Date()),
        payload: {
          billId: reminder.billId,
          billNumber: reminder.bill.billNumber,
          reminderId: reminder.id,
          templateId: reminder.rule.templateId,
        },
      });
      await prisma.whatsAppReminder.update({
        where: { id: reminder.id },
        data: { status: "completed", outboxId: outbox.id },
      });
      if (outbox.created) queued += 1;
    } catch (err) {
      await prisma.whatsAppReminder.update({
        where: { id: reminder.id },
        data: { status: "skipped" },
      });
      logger.error("Failed to enqueue WhatsApp reminder", {
        reminderId: reminder.id,
        error: (err as Error).message,
      });
    }
  }
  return queued;
}

export async function listReminderRules(_branchId?: string) {
  const branchId = await getConfigBranchId();
  return prisma.whatsAppReminderRule.findMany({
    where: { branchId },
    include: { template: true },
    orderBy: { daysAfterBill: "asc" },
  });
}

export async function saveReminderRule(
  _branchId: string,
  input: {
    id?: string;
    name?: string;
    enabled?: boolean;
    daysAfterBill?: number;
    templateId?: string | null;
  },
  actorId?: string
) {
  const branchId = await getConfigBranchId();
  const existing = input.id
    ? await prisma.whatsAppReminderRule.findFirst({ where: { id: input.id, branchId } })
    : null;
  if (input.id && !existing) throw new AppError(404, "Reminder rule not found");
  const templateId = input.templateId === undefined ? existing?.templateId : input.templateId;
  const enabled = input.enabled ?? existing?.enabled ?? false;
  if (templateId) {
    const template = await prisma.whatsAppTemplate.findFirst({
      where: { id: templateId, branchId, eventKey: "PAYMENT_BALANCE_DUE", category: "utility" },
    });
    if (!template) throw new AppError(400, "Select a payment reminder template");
    if (enabled && template.localStatus !== "approved_confirmed")
      throw new AppError(400, "Verify the template in Meta before enabling reminders");
  } else if (enabled)
    throw new AppError(400, "Select an approved template before enabling reminders");
  if (input.id) {
    return prisma.whatsAppReminderRule.update({
      where: { id: input.id, branchId },
      data: {
        name: input.name,
        enabled: input.enabled,
        daysAfterBill: input.daysAfterBill,
        templateId: input.templateId,
        updatedBy: actorId,
      },
    });
  }
  return prisma.whatsAppReminderRule.create({
    data: {
      branchId,
      name: input.name || `${input.daysAfterBill || 7} day reminder`,
      enabled: Boolean(input.enabled),
      daysAfterBill: input.daysAfterBill || 7,
      templateId: input.templateId || null,
      createdBy: actorId,
    },
  });
}

export async function deleteReminderRule(_branchId: string, id: string) {
  const branchId = await getConfigBranchId();
  const rule = await prisma.whatsAppReminderRule.findFirst({ where: { id, branchId } });
  if (!rule) return false;
  await prisma.whatsAppReminder.updateMany({
    where: { ruleId: id, status: "pending" },
    data: { status: "cancelled" },
  });
  await prisma.whatsAppReminderRule.delete({ where: { id } });
  return true;
}

export async function getReminderSummary(branchId: string) {
  const configBranchId = await getConfigBranchId();
  const [pending, queued, skipped, rules] = await Promise.all([
    prisma.whatsAppReminder.count({ where: { branchId, status: "pending" } }),
    prisma.whatsAppReminder.count({ where: { branchId, status: "queued" } }),
    prisma.whatsAppReminder.count({ where: { branchId, status: "skipped" } }),
    prisma.whatsAppReminderRule.count({ where: { branchId: configBranchId, enabled: true } }),
  ]);
  return { pending, queued, skipped, enabledRules: rules };
}
