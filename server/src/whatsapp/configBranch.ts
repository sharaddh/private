import { prisma } from "../db/prisma";

/**
 * WhatsApp configuration (branch settings, template mappings, triggers,
 * reminder rules) is shared by every branch. Only stats/logs/campaigns/
 * consent remain branch-scoped.
 *
 * The branch that owns the shared configuration is selected in this order:
 * 1. WHATSAPP_CONFIG_BRANCH_ID env (explicit pin, e.g. the Govindpuri branch).
 * 2. A branch with approved/confirmed Meta templates.
 * 3. A branch with WhatsApp sending enabled.
 * 4. The oldest branch.
 */
export async function getConfigBranchId(): Promise<string> {
  const explicit = (process.env.WHATSAPP_CONFIG_BRANCH_ID || "").trim();
  if (explicit) return explicit;

  const approved = await prisma.whatsAppTemplate.findFirst({
    where: { localStatus: "approved_confirmed" },
    orderBy: { mappedAt: "desc" },
    select: { branchId: true },
  });
  if (approved) return approved.branchId;

  const enabled = await prisma.whatsAppSetting.findFirst({
    where: { OR: [{ sendEnabled: true }, { campaignSendEnabled: true }] },
    select: { branchId: true },
  });
  if (enabled) return enabled.branchId;

  const branch = await prisma.branch.findFirst({
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (!branch) throw new Error("No branch found for shared WhatsApp configuration");
  return branch.id;
}
