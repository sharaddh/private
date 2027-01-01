import { deliveredBalance } from "../services/deliveredBalance";
import { getEventDefinition, ORDER_STATUS_EVENT_MAP } from "./types";
import { orderNumber } from "../utils/orderNumber";
import { prisma } from "../db/prisma";
import { generatePrescriptionPdf } from "../utils/prescriptionPdf";
import { formatISTDate } from "../utils/date";
import { generateBillPdf } from "../utils/pdf";
import { TemplateMappingError } from "./templates";

export interface EventDataContext {
  category: "transactional" | "marketing";
  eventKey: string;
  customerId: string;
  customerName: string;
  values: Record<string, string>;
  document?: {
    buffer: Buffer;
    filename: string;
    mimeType: string;
  };
}

function money(value: number | null | undefined): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(Number(value || 0));
}

async function customerFor(customerId: string, branchId: string) {
  const customer = await prisma.customer.findFirst({
    where: { id: customerId, branchId },
    select: { id: true, name: true, mobile: true },
  });
  if (!customer) throw new TemplateMappingError("Customer no longer exists", "customer_missing");
  return customer;
}

export async function buildEventContext(params: {
  branchId: string;
  eventKey: string;
  entityType: string;
  entityId: string;
  customerId: string;
  payload: Record<string, unknown>;
}): Promise<EventDataContext> {
  const customer = await customerFor(params.customerId, params.branchId);
  const values: Record<string, string> = {
    customer_name: customer.name || "Customer",
    customer_mobile: customer.mobile || "",
  };

  if (params.eventKey.startsWith("ORDER_")) {
    const order = await prisma.order.findFirst({
      where: { id: params.entityId, branchId: params.branchId, customerId: params.customerId },
    });
    if (!order) throw new TemplateMappingError("Order no longer exists", "order_missing");
    if (params.eventKey === "ORDER_CREATED" && order.status !== "Draft")
      throw new TemplateMappingError("Draft has already progressed", "stale_draft");
    if (
      ["ORDER_PROCESSING", "ORDER_READY", "ORDER_DELIVERED", "ORDER_CANCELLED"].includes(
        params.eventKey
      ) &&
      ORDER_STATUS_EVENT_MAP[order.status] !== params.eventKey
    )
      throw new TemplateMappingError("Order has moved to another stage", "stale_status");
    if (params.eventKey === "ORDER_CONFIRMED" && ["Cancelled", "Draft"].includes(order.status))
      throw new TemplateMappingError("Order no longer confirmed", "stale_status");
    if (params.eventKey === "ORDER_LENS_EXPIRY") {
      const expiry = String(params.payload.expiry || "");
      if (
        order.status !== "Delivered" ||
        !Array.isArray(order.lensDetails) ||
        !order.lensDetails.some(
          (l) => l && typeof l === "object" && !Array.isArray(l) && l.expiry === expiry
        )
      )
        throw new TemplateMappingError(
          "Lens order is not delivered or date changed",
          "stale_status"
        );
      values.expiry_date = expiry.split("-").reverse().join("/");
    }
    values.order_number = orderNumber(order.id);
    const bill = await prisma.bill.findFirst({
      where: {
        branchId: params.branchId,
        customerId: params.customerId,
        orderId: order.id,
        status: "Active",
      },
      orderBy: { createdAt: "desc" },
    });
    if (bill) {
      values.bill_number = bill.billNumber;
      values.pending_amount = money(bill.pendingAmount);
      values.total_amount = money(bill.totalAmount);
    }
  } else if (params.eventKey === "PRESCRIPTION_DOCUMENT") {
    const rx = await prisma.prescription.findFirst({
      where: { id: params.entityId, branchId: params.branchId, customerId: params.customerId },
      include: {
        visit: { select: { branchId: true, customerId: true, visitDate: true, doctorName: true } },
      },
    });
    if (
      !rx ||
      !params.payload.manualDocument ||
      rx.updatedAt.toISOString() !== params.payload.version ||
      (rx.visit &&
        (rx.visit.customerId !== params.customerId || rx.visit.branchId !== params.branchId))
    )
      throw new TemplateMappingError("Prescription changed or unavailable", "stale_status");
    values.visit_date = formatISTDate(rx.visit?.visitDate || rx.createdAt);
    const buffer = await generatePrescriptionPdf(
      rx,
      customer.name,
      values.visit_date,
      rx.visit?.doctorName
    );
    return {
      category: "transactional",
      eventKey: params.eventKey,
      customerId: customer.id,
      customerName: customer.name,
      values,
      document: { buffer, filename: "KMJ-Prescription.pdf", mimeType: "application/pdf" },
    };
  } else if (params.eventKey === "INVOICE_GENERATED") {
    const bill = await prisma.bill.findFirst({
      where: { id: params.entityId, branchId: params.branchId },
      include: {
        items: true,
        customer: { select: { id: true, name: true, mobile: true, customerId: true } },
      },
    });
    if (!bill) throw new TemplateMappingError("Invoice no longer exists", "invoice_missing");
    if (bill.customerId !== params.customerId) {
      throw new TemplateMappingError(
        "Invoice does not belong to the requested customer",
        "invoice_customer_mismatch"
      );
    }
    if (params.payload.manualDocument && bill.updatedAt.toISOString() !== params.payload.version)
      throw new TemplateMappingError("Invoice changed after confirmation", "stale_status");
    if (bill.status !== "Active")
      throw new TemplateMappingError("Invoice is not active", "invoice_cancelled");
    const settings = await prisma.settings.findUnique({ where: { branchId: params.branchId } });
    const buffer = await generateBillPdf(
      {
        billNumber: bill.billNumber,
        createdAt: bill.createdAt,
        items: bill.items,
        subtotal: bill.subtotal,
        discount: bill.discount,
        tax: bill.tax,
        advancePaid: bill.advancePaid,
        pendingAmount: bill.pendingAmount,
        totalAmount: bill.totalAmount,
        status: bill.status,
      },
      bill.customer,
      {
        ...settings,
      }
    );
    if (buffer.length < 1000 || !buffer.subarray(0, 4).equals(Buffer.from("%PDF"))) {
      throw new TemplateMappingError("Invoice PDF generation failed", "pdf_incomplete");
    }
    values.bill_number = bill.billNumber;
    values.total_amount = money(bill.totalAmount);
    values.pending_amount = money(bill.pendingAmount);
    return {
      category: "transactional",
      eventKey: params.eventKey,
      customerId: bill.customerId,
      customerName: bill.customer.name || customer.name || "Customer",
      values,
      document: {
        buffer,
        filename: `Invoice-${bill.billNumber}.pdf`,
        mimeType: "application/pdf",
      },
    };
  } else if (params.eventKey.startsWith("PAYMENT_")) {
    const billId = String(params.payload.billId || "");
    if (!billId) throw new TemplateMappingError("Bill reference is missing", "bill_missing");
    const bill = await prisma.bill.findFirst({
      where: {
        id: billId,
        branchId: params.branchId,
        ...(params.payload.manualBalance === true ? deliveredBalance(params.branchId) : {}),
      },
    });
    if (
      params.payload.manualBalance === true &&
      (!bill ||
        billId !== params.entityId ||
        bill.updatedAt.toISOString() !== params.payload.version ||
        bill.pendingAmount !== params.payload.amount)
    )
      throw new TemplateMappingError("Balance or delivery changed", "stale_status");
    if (!bill) throw new TemplateMappingError("Bill no longer exists", "bill_missing");
    if (bill.customerId !== params.customerId) {
      throw new TemplateMappingError(
        "Bill does not belong to the requested customer",
        "bill_customer_mismatch"
      );
    }
    if (bill.status === "Cancelled") {
      throw new TemplateMappingError("Invoice is cancelled", "invoice_cancelled");
    }
    if (params.eventKey === "PAYMENT_BALANCE_DUE" && bill.pendingAmount <= 0) {
      throw new TemplateMappingError("Balance is already settled", "nothing_due");
    }
    const paymentId = String(params.payload.paymentId || "");
    const payment = paymentId
      ? await prisma.payment.findFirst({
          where: {
            id: paymentId,
            branchId: params.branchId,
            billId,
            customerId: params.customerId,
          },
        })
      : null;
    values.bill_number = bill.billNumber;
    if (paymentId && !payment)
      throw new TemplateMappingError("Payment no longer on this bill", "payment_removed");
    values.amount = money(Number(params.payload.amount || payment?.amount || 0));
    values.pending_amount = money(bill.pendingAmount);
    values.total_amount = money(bill.totalAmount);
  } else if (params.eventKey === "MARKETING_CAMPAIGN") {
    values.customer_name = customer.name || "Customer";
  }

  return {
    category:
      getEventDefinition(params.eventKey)?.category === "marketing" ? "marketing" : "transactional",
    eventKey: params.eventKey,
    customerId: customer.id,
    customerName: customer.name || "Customer",
    values,
  };
}
