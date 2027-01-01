import { captureCounterConsent } from "../whatsapp/counterConsent";
import type { JwtPayload } from "../types";
import { Customer } from "../models/customer";
import { Visit } from "../models/visit";
import { Order } from "../models/order";
import { Bill } from "../models/bill";
import { Prescription } from "../models/prescription";
import { prisma, type Prisma } from "../db/prisma";
import { paginateFind, parseDateRange, prismaDateRange } from "../utils/pagination";
import { requireBranchId } from "../utils/scope";
import { AppError } from "../middleware/errorHandler";
import { restoreStockForOrder, type OrderStockRef } from "./inventory.service";
import type { PaginatedResult } from "../types";

interface CustomerFilters {
  search?: string;
  phone?: string;
  hasBalance?: boolean;
  noVisits?: boolean;
  isAyushman?: boolean;
  startDate?: string;
  endDate?: string;
  page?: string;
  limit?: string;
  cursor?: string;
}

interface CreateCustomerData {
  whatsappOptInMobile?: string;
  name: string;
  mobile: string;
  email?: string;
  age?: number;
  gender?: string;
  alternateMobile?: string;
  address?: string;
  city?: string;
  tags?: string[];
  // Ayushman Bharat Scheme fields
  isAyushman?: boolean;
  abhaNumber?: string;
  ayushmanLastUsedAt?: Date | string;
  ayushmanUsedYear?: number;
}

interface UpdateCustomerData {
  name?: string;
  mobile?: string;
  email?: string;
  age?: number | null;
  gender?: string;
  alternateMobile?: string;
  address?: string;
  city?: string;
  tags?: string[];
  // Ayushman Bharat Scheme fields
  isAyushman?: boolean;
  abhaNumber?: string;
  ayushmanLastUsedAt?: Date | string;
  ayushmanUsedYear?: number;
}

interface CustomerResult {
  id: string;
  customerId: string;
  name: string;
  email?: string;
  age?: number;
  gender?: string;
  mobile: string;
  alternateMobile?: string;
  address?: string;
  city?: string;
  tags: string[];
  totalVisits: number;
  totalSpent: number;
  pendingAmount: number;
  // Ayushman Bharat Scheme fields
  isAyushman?: boolean;
  abhaNumber?: string;
  ayushmanLastUsedAt?: Date | null;
  ayushmanUsedYear?: number | null;
  createdAt: Date;
  updatedAt: Date;
}

interface OrderSummaryItem {
  id: string;
  customerId: string;
  visitId?: string;
  frame?: string | null;
  frameBrand?: string | null;
  frameModel?: string | null;
  frameColor?: string | null;
  framePrice?: number | null;
  lens?: string | null;
  lensBrand?: string | null;
  lensType?: string | null;
  lensIndex?: string | null;
  lensPrice?: number | null;
  coating?: string | null;
  coatingPrice?: number | null;
  accessories?: string[] | null;
  quantity?: number | null;
  status?: string | null;
  createdAt?: Date | null;
}

interface PrescriptionSummaryItem {
  id: string;
  customerId: string;
  visitId?: string;
  rightEye?: Prisma.JsonValue;
  leftEye?: Prisma.JsonValue;
  pd?: string | null;
  notes?: string | null;
  createdAt?: Date | null;
}

interface CustomerSummary extends CustomerResult {
  visitCount: number;
  orderCount: number;
  totalBilled: number;
  lastOrder: OrderSummaryItem | null;
  lastPrescription: PrescriptionSummaryItem | null;
  recentOrders: OrderSummaryItem[];
}

function generateCustomerId(): string {
  return `CUST-${Date.now()}`;
}

export async function listCustomers(
  filters: CustomerFilters
): Promise<PaginatedResult<CustomerResult>> {
  const where: Record<string, unknown> = {};

  if (filters.phone) {
    where.mobile = { contains: filters.phone, mode: "insensitive" };
  }

  if (filters.isAyushman !== undefined) {
    where.isAyushman = filters.isAyushman;
  }

  if (filters.hasBalance) where.pendingAmount = { gt: 0 };
  if (filters.noVisits) where.totalVisits = 0;

  if (filters.search) {
    const s = filters.search.trim();
    where.OR = [
      { name: { contains: s, mode: "insensitive" } },
      { mobile: { contains: s, mode: "insensitive" } },
      { customerId: { contains: s, mode: "insensitive" } },
      { email: { contains: s, mode: "insensitive" } },
      { alternateMobile: { contains: s, mode: "insensitive" } },
      { city: { contains: s, mode: "insensitive" } },
    ];
  }

  const { start, end } = parseDateRange({
    startDate: filters.startDate,
    endDate: filters.endDate,
  });
  const dateRange = prismaDateRange("createdAt", start, end);
  if (dateRange) {
    Object.assign(where, dateRange);
  }

  return paginateFind(
    (args) => Customer.findMany(args),
    (w) => Customer.count({ where: w }),
    {
      page: filters.page,
      limit: filters.limit,
      cursor: filters.cursor,
    },
    { where, orderBy: [{ createdAt: "desc" }, { id: "desc" }] }
  ) as Promise<PaginatedResult<CustomerResult>>;
}

export interface CustomerSuggestionData {
  names: string[];
  cities: string[];
}

export async function getCustomerSuggestions(): Promise<CustomerSuggestionData> {
  const branchId = requireBranchId();
  // Prisma distinct may deduplicate after retrieval. Return only the actual suggestions.
  const [suggestions] = await prisma.$queryRaw<CustomerSuggestionData[]>`
 SELECT ARRAY(SELECT DISTINCT btrim(name) AS n FROM customers
   WHERE "branchId"=${branchId} AND btrim(name)<>'' ORDER BY n LIMIT 5000) AS names,
 ARRAY(SELECT DISTINCT btrim(city) AS c FROM customers
   WHERE "branchId"=${branchId} AND btrim(city)<>'' ORDER BY c LIMIT 2000) AS cities`;
  return suggestions;
}

export async function getCustomerById(id: string): Promise<CustomerResult> {
  const customer = await Customer.findUnique({ where: { id } });
  if (!customer) {
    throw new AppError(404, "Customer not found");
  }
  return customer as CustomerResult;
}

export async function createCustomer(
  data: CreateCustomerData,
  actor?: JwtPayload
): Promise<CustomerResult> {
  if (!data.name?.trim()) {
    throw new AppError(400, "Name is required");
  }
  if (!data.mobile?.trim()) {
    throw new AppError(400, "Mobile is required");
  }

  const { whatsappOptInMobile, ...fields } = data;
  const branchId = requireBranchId();
  const input = {
    ...fields,
    branchId,
    customerId: generateCustomerId(),
    mobile: data.mobile.trim(),
  };
  const customer = whatsappOptInMobile
    ? await prisma.$transaction(async (tx) => {
        const created = await tx.customer.create({ data: input });
        await captureCounterConsent(
          tx,
          branchId,
          created.id,
          whatsappOptInMobile,
          "customer_registration",
          actor
        );
        return created;
      })
    : await Customer.create({ data: input });

  return customer as CustomerResult;
}

export async function updateCustomer(
  id: string,
  updates: UpdateCustomerData
): Promise<CustomerResult> {
  const existing = await Customer.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError(404, "Customer not found");
  }

  const customer = await Customer.update({
    where: { id },
    data: updates,
  });

  return customer as CustomerResult;
}

export async function deleteCustomer(id: string): Promise<void> {
  const branchId = requireBranchId();
  const where = { branchId, customerId: id };
  await prisma.$transaction(async (tx) => {
    // Serialize deletes before restoring stock. A concurrent delete must not restock twice.
    const rows = await tx.$queryRaw<Array<{ _id: string }>>`
      SELECT "_id" FROM customers WHERE "_id" = ${id} AND "branchId" = ${branchId} FOR UPDATE
    `;
    if (!rows.length) throw new AppError(404, "Customer not found");

    // A worker claims a pending event as processing (campaign: queued). Remove unclaimed
    // work first so it cannot be picked up between checking and deleting the customer.
    await tx.whatsAppOutbox.deleteMany({ where: { ...where, status: { not: "processing" } } });
    await tx.whatsAppCampaignRecipient.deleteMany({
      where: { ...where, status: { not: "queued" } },
    });
    if (
      (await tx.whatsAppOutbox.findFirst({ where, select: { id: true } })) ||
      (await tx.whatsAppCampaignRecipient.findFirst({ where, select: { id: true } }))
    ) {
      throw new AppError(
        409,
        "WhatsApp is sending a message for this customer. Try again shortly."
      );
    }

    // Reminders also reference bills. The independent phone-level STOP list survives,
    // and the message log uses ON DELETE SET NULL for both customer and outbox.
    await tx.whatsAppReminder.deleteMany({ where });
    await tx.whatsAppConsentAudit.deleteMany({ where });
    await tx.whatsAppPreference.deleteMany({ where });

    // Restore stock for this customer's orders before deleting them, mirroring
    // deleteOrder so inventory isn't permanently lost.
    const orders = await tx.order.findMany({
      where,
      include: { stockItems: true },
    });
    for (const order of orders) {
      // Cancelled orders already restored their stock when they transitioned.
      // Restoring again here would inflate inventory.
      if (order.status === "Cancelled") continue;
      await restoreStockForOrder(order as OrderStockRef, tx, branchId);
    }

    const bills = await tx.bill.findMany({
      where,
      select: { id: true, status: true, stockItems: true },
    });
    for (const bill of bills) {
      if (bill.status !== "Cancelled" && bill.stockItems.length) {
        const stockItems = bill.stockItems.map(({ sku, quantity }) => ({
          sku: sku ?? undefined,
          quantity,
        }));
        await restoreStockForOrder({ stockItems }, tx, branchId);
      }
    }
    if (bills.length) {
      const billIds = bills.map((b) => b.id);
      await tx.billItem.deleteMany({ where: { billId: { in: billIds } } });
      await tx.billStockItem.deleteMany({ where: { billId: { in: billIds } } });
    }

    const orderIds = orders.map((o) => o.id);
    if (orderIds.length) {
      await tx.orderStockItem.deleteMany({ where: { orderId: { in: orderIds } } });
    }

    await tx.payment.deleteMany({ where });
    await tx.delivery.deleteMany({ where });
    await tx.bill.deleteMany({ where });
    await tx.order.deleteMany({ where });
    await tx.prescription.deleteMany({ where });
    await tx.visit.deleteMany({ where });
    await tx.customer.delete({ where: { id, branchId } });
  });
}

export async function getCustomerSummary(id: string): Promise<CustomerSummary> {
  const customer = await Customer.findUnique({ where: { id } });
  if (!customer) {
    throw new AppError(404, "Customer not found");
  }

  const [visitCount, orderCount, billAgg, lastOrder, lastPrescription, recentOrders] =
    await Promise.all([
      Visit.count({ where: { customerId: id } }),
      Order.count({ where: { customerId: id } }),
      Bill.aggregate({
        where: { customerId: id, status: "Active" },
        _sum: { totalAmount: true },
      }),
      Order.findFirst({ where: { customerId: id }, orderBy: { createdAt: "desc" } }),
      Prescription.findFirst({ where: { customerId: id }, orderBy: { createdAt: "desc" } }),
      Order.findMany({ where: { customerId: id }, orderBy: { createdAt: "desc" }, take: 5 }),
    ]);

  return {
    ...(customer as CustomerResult),
    visitCount,
    orderCount,
    totalBilled: billAgg._sum?.totalAmount ?? 0,
    lastOrder: (lastOrder as OrderSummaryItem) ?? null,
    lastPrescription: (lastPrescription as PrescriptionSummaryItem) ?? null,
    recentOrders: (recentOrders as OrderSummaryItem[] | null) ?? [],
  };
}
