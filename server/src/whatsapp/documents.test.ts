import { sendBalanceReminder } from "./balanceReminder";
import { beforeEach, expect, it, vi } from "vitest";
import { documentPreview, sendDocument } from "./documents";
import { buildEventContext } from "./context";
import { prescriptionRows } from "../utils/prescriptionPdf";
const db = vi.hoisted(() => ({
  prescription: { findFirst: vi.fn() },
  bill: { findFirst: vi.fn() },
  customer: { findFirst: vi.fn() },
  whatsAppTemplate: { findFirst: vi.fn() },
  whatsAppOutbox: { findFirst: vi.fn() },
  enqueue: vi.fn(),
  verify: vi.fn(),
  eligibility: vi.fn(),
}));
vi.mock("../db/prisma", () => ({ prisma: db }));
vi.mock("./settings", () => ({ getSendGate: async () => ({ allowed: true }) }));
vi.mock("./configBranch", () => ({ getConfigBranchId: async () => "b" }));
vi.mock("./config", () => ({
  getWhatsAppConfig: () => ({ provider: "meta", defaultCountryCode: "91" }),
}));
vi.mock("./templateApproval", () => ({ verifyTemplateApproval: db.verify }));
vi.mock("./consent", () => ({ checkEligibility: db.eligibility }));
vi.mock("./events", () => ({ enqueueEvent: db.enqueue }));
vi.mock("./wake", () => ({ requestWhatsAppWorkerTick: vi.fn() }));
const version = "2026-12-02T10:00:00.000Z";
const confirm = { customerId: "c", phone: "+919000000000", version };
const customer = { id: "c", name: "Asha", mobile: "9000000000", branchId: "b" };
const base = {
  customerId: "c",
  updatedAt: new Date(version),
  createdAt: new Date(version),
  customer,
};
const rx = {
  ...base,
  rightEye: { dv: { sph: 0, cyl: -1.25, axis: 90, va: "6/6", add: 2 }, nv: { sph: 2 } },
  leftEye: { single: { sph: -1 } },
  pd: "62",
  pdLeft: null,
  pdRight: null,
  visit: { visitDate: new Date("2026-12-01T04:30:00Z"), branchId: "b", customerId: "c" },
};
beforeEach(() => {
  vi.resetAllMocks();
  db.prescription.findFirst.mockResolvedValue(rx);
  db.bill.findFirst.mockResolvedValue({ ...base, status: "Active", billNumber: "KMJ-11" });
  db.customer.findFirst.mockResolvedValue(customer);
  db.whatsAppTemplate.findFirst.mockResolvedValue({ id: "template" });
  db.eligibility.mockResolvedValue({ eligible: true, phoneE164: confirm.phone });
  db.enqueue.mockResolvedValue({ created: true });
});
it.each(["bill", "rx"])("queues only the confirmed %s document", async (kind) => {
  expect(await sendDocument("b", kind, "doc", confirm)).toEqual({ queued: true });
  expect(db.verify).toHaveBeenCalledWith(
    kind === "bill" ? "kmj_invoice_document" : "kmj_prescription_document",
    "en",
    "utility",
    "document",
    kind === "bill" ? 3 : 2
  );
  expect(db.enqueue).toHaveBeenCalledWith(
    expect.objectContaining({
      entityId: "doc",
      branchId: "b",
      customerId: "c",
      payload: expect.objectContaining({ manualDocument: true, version, phone: confirm.phone }),
    })
  );
});
it("blocks stale confirmation, cancelled bills, missing approval, opt outs and duplicate requests", async () => {
  for (const mismatch of [{ phone: "+919111111111" }, { customerId: "other" }, { version: "old" }])
    await expect(sendDocument("b", "rx", "doc", { ...confirm, ...mismatch })).rejects.toThrow(
      /changed/
    );
  db.bill.findFirst.mockResolvedValueOnce({ ...base, status: "Cancelled" });
  await expect(documentPreview("b", "bill", "doc")).rejects.toThrow(/Cancelled/);
  db.whatsAppTemplate.findFirst.mockResolvedValueOnce(null);
  await expect(sendDocument("b", "rx", "doc", confirm)).rejects.toThrow(/approval/);
  db.eligibility.mockResolvedValueOnce({ eligible: false });
  await expect(sendDocument("b", "bill", "doc", confirm)).rejects.toThrow(/not enabled/);
  db.whatsAppOutbox.findFirst.mockResolvedValueOnce({ id: "queued" });
  await expect(sendDocument("b", "bill", "doc", confirm)).rejects.toThrow(/already queued/);
  expect(db.enqueue).not.toHaveBeenCalled();
});
it("generates an Rx PDF for the selected visit and refuses changed readings", async () => {
  expect(prescriptionRows(rx)).toEqual([
    ["Right (OD)", "DV", "0.00", "-1.25", "90", "6/6"],
    ["Right (OD)", "NV", "+2.00", "", "", ""],
    ["Right (OD)", "ADD", "+2.00", "", "", ""],
    ["Left (OS)", "Rx", "-1.00", "", "", ""],
  ]);
  const params = {
    eventKey: "PRESCRIPTION_DOCUMENT",
    entityType: "prescription",
    branchId: "b",
    customerId: "c",
    entityId: "doc",
    payload: { manualDocument: true, version },
  };
  const result = await buildEventContext(params);
  expect(result.document?.buffer.subarray(0, 4).toString()).toBe("%PDF");
  expect(result.values.visit_date).toEqual("01 Dec 2026");
  expect(db.prescription.findFirst).toHaveBeenCalledWith(
    expect.objectContaining({ where: { branchId: "b", customerId: "c", id: "doc" } })
  );
  await expect(
    buildEventContext({ ...params, payload: { manualDocument: true, version: "old" } })
  ).rejects.toThrow(/changed/);
});

const dueBill = {
  ...base,
  pendingAmount: 800,
  billNumber: "B-114",
  status: "Active",
  order: { customerId: "c" },
};
const confirmedBill = { ...confirm, amount: 800 };

it("queues the confirmed delivered balance with the verified Meta utility template", async () => {
  db.bill.findFirst.mockResolvedValue(dueBill);
  await expect(sendBalanceReminder("b", "bill", confirmedBill)).resolves.toEqual({ queued: true });
  expect(db.verify).toHaveBeenCalledWith("kmj_payment_reminder", "en", "utility", "none", 3);
  expect(db.enqueue).toHaveBeenCalledWith(
    expect.objectContaining({
      branchId: "b",
      entityType: "invoice",
      entityId: "bill",
      customerId: "c",
      eventType: "PAYMENT_BALANCE_DUE",
      eventVersion: expect.stringMatching(/^balance:\d{4}-\d\d-\d\d$/),
      payload: expect.objectContaining({ manualBalance: true, amount: 800, phone: confirm.phone }),
    })
  );
});

it("blocks changed, duplicate, ineligible and unapproved reminders", async () => {
  db.bill.findFirst.mockResolvedValue(dueBill);
  const send = () => sendBalanceReminder("b", "bill", confirmedBill);
  db.bill.findFirst.mockResolvedValueOnce({ ...dueBill, pendingAmount: 700 });
  await expect(send()).rejects.toThrow(/changed/);
  db.whatsAppOutbox.findFirst.mockResolvedValueOnce({ id: "prior" });
  await expect(send()).rejects.toThrow(/requested today/);
  db.eligibility.mockResolvedValueOnce({ eligible: false });
  await expect(send()).rejects.toThrow(/eligible/);
  db.whatsAppTemplate.findFirst.mockResolvedValueOnce(null);
  await expect(send()).rejects.toThrow(/Verify/);
  expect(db.enqueue).not.toHaveBeenCalled();
});

it("rechecks the delivered bill at dispatch even after confirmation", async () => {
  const send = () =>
    buildEventContext({
      branchId: "b",
      customerId: "c",
      entityId: "bill",
      entityType: "invoice",
      eventKey: "PAYMENT_BALANCE_DUE",
      payload: { manualBalance: true, billId: "bill", amount: 800, version },
    });
  db.bill.findFirst.mockResolvedValueOnce(null);
  await expect(send()).rejects.toThrow(/changed/);
  db.bill.findFirst.mockResolvedValueOnce({ ...dueBill, pendingAmount: 200 });
  await expect(send()).rejects.toThrow(/changed/);
  db.bill.findFirst.mockResolvedValueOnce(dueBill);
  const result = await send();
  expect(result.values.pending_amount).toBe("₹800");
});
