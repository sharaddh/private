import PDFKit from "pdfkit";
import { formatISTDate } from "./date";

interface PdfBillItem {
  description?: string;
  quantity?: number;
  unitPrice?: number;
  total?: number;
}

interface PdfBill {
  billNumber?: string;
  createdAt?: Date;
  items?: PdfBillItem[];
  subtotal?: number;
  discount?: number;
  tax?: number;
  advancePaid?: number;
  pendingAmount?: number;
  totalAmount?: number;
  status?: string;
}

interface PdfCustomer {
  name?: string;
  mobile?: string | null;
  address?: string;
  customerId?: string | null;
}

interface PdfSettings {
  shopName?: string;
  shopAddress?: string;
  shopPhone?: string;
  shopEmail?: string;
  logo?: string;
}

export async function generateBillPdf(
  bill: PdfBill,
  customer: PdfCustomer,
  settings: PdfSettings
): Promise<Buffer> {
  const doc = new PDFKit({
    size: "A4",
    margin: 0,
    info: { Title: "KMJ Optical invoice " + (bill.billNumber || "") },
  });
  doc.registerFont(
    "Regular",
    require.resolve("@expo-google-fonts/noto-sans-devanagari/400Regular/NotoSansDevanagari_400Regular.ttf")
  );
  doc.registerFont(
    "Bold",
    require.resolve("@expo-google-fonts/noto-sans-devanagari/700Bold/NotoSansDevanagari_700Bold.ttf")
  );
  const margin = 38,
    width = doc.page.width - 2 * margin,
    bottom = doc.page.height - 80;
  const ink = "#162f33",
    accent = "#075e4e",
    muted = "#516268";
  const text = (
    str: string,
    x: number,
    y: number,
    w: number,
    size = 10,
    bold = false,
    color = ink,
    right = false
  ) => {
    doc
      .fillColor(color)
      .font(bold ? "Bold" : "Regular")
      .fontSize(size)
      .text(str, x, y, { width: w, align: right ? "right" : "left", lineGap: 2 });
    return doc.y;
  };
  const money = (value = 0) => "₹" + value.toFixed(2);
  const rule = (y: number) =>
    doc
      .moveTo(margin, y)
      .lineTo(margin + width, y)
      .strokeColor("#dae6e4")
      .stroke();
  let page = 0;
  function heading() {
    if (page++) doc.addPage();
    doc.rect(0, 0, doc.page.width, 7).fill(accent);
    let x = margin;
    if (settings.logo?.startsWith("data:image/")) {
      try {
        doc.image(settings.logo, margin, 36, { fit: [34, 34] });
        x += 44;
      } catch {
        /* optional logo */
      }
    }
    let y = text(settings.shopName || "KMJ Optical", x, 33, 350 - (x - margin), 18, true, accent);
    text("INVOICE", 390, 34, 167, 14, true, ink, true);
    text(bill.billNumber || "", 375, 57, 182, 10, false, muted, true);
    y = Math.max(82, y + 6);
    if (page === 1) {
      const details = [settings.shopAddress, settings.shopPhone, settings.shopEmail]
        .filter(Boolean)
        .join("  •  ");
      if (details) y = text(details, margin, y, width, 10, false, muted) + 12;
      rule(y);
      text("BILL TO", margin, y + 16, 260, 9, true, muted);
      text("DATE", 390, y + 16, 167, 9, true, muted, true);
      text(
        bill.createdAt ? formatISTDate(bill.createdAt) : "—",
        355,
        y + 33,
        202,
        11,
        false,
        ink,
        true
      );
      y = text(customer.name || "Customer", margin, y + 33, 300, 12, true) + 4;
      const contact = [customer.customerId, customer.mobile, customer.address]
        .filter(Boolean)
        .join("  •  ");
      if (contact) y = text(contact, margin, y, 320, 10, false, muted);
    }
    y += 20;
    doc.rect(margin, y, width, 30).fill(accent);
    for (const [i, label] of ["Description", "Qty", "Unit price", "Amount"].entries()) {
      text(label, [48, 290, 340, 442][i], y + 8, [231, 40, 92, 105][i], 10, true, "white", i > 0);
    }
    text("Thank you for visiting KMJ Optical", margin, bottom + 35, 345, 9, false, muted);
    text("Page " + page, 420, bottom + 35, 137, 9, false, muted, true);
    return y + 39;
  }
  let y = heading();
  for (const item of bill.items || []) {
    const description = item.description || "Item";
    const height = Math.max(
      32,
      doc.font("Regular").fontSize(10).heightOfString(description, { width: 231, lineGap: 2 }) + 16
    );
    if (y + height > bottom) y = heading();
    const qty = item.quantity ?? 1;
    const price = item.unitPrice ?? 0;
    text(description, 48, y, 231);
    text(String(qty), 290, y, 40, 10, false, ink, true);
    text(money(price), 340, y, 92, 10, false, ink, true);
    text(money(item.total ?? qty * price), 442, y, 105, 10, false, ink, true);
    y += height;
    rule(y - 8);
  }
  const rows: [string, number][] = [["Subtotal", bill.subtotal ?? 0]];
  if (bill.discount) rows.push(["Discount", -bill.discount]);
  if (bill.tax) rows.push(["Tax (GST)", bill.tax]);
  rows.push(
    ["Total", bill.totalAmount ?? 0],
    ["Paid", bill.advancePaid ?? 0],
    ["Balance due", bill.pendingAmount ?? 0]
  );
  if (y + rows.length * 27 + 20 > bottom) y = heading();
  y += 12;
  for (const [label, value] of rows) {
    const highlight = label === "Balance due";
    if (highlight) doc.rect(298, y - 5, 259, 28).fill("#e3f5ee");
    text(label, 308, y, 100, 11, highlight, accent);
    text(money(value), 410, y, 137, 11, true, ink, true);
    y += 27;
  }
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.once("error", reject);
    doc.once("end", () => resolve(Buffer.concat(chunks)));
    doc.end();
  });
}

export const downloadBillPdf = generateBillPdf;
export const openBillPdf = generateBillPdf;

interface WithdrawalPdfItem {
  coating: string;
  lensType: string;
  powerKey: string;
  quantity: number;
  price?: number;
  fogMark?: string;
}

const LENS_TYPE_LABEL: Record<string, string> = {
  sph: "SPH",
  cyl: "CYL",
  compound: "Compound",
};

function formatPower(powerKey: string): string {
  if (!powerKey) return "—";
  if (powerKey.includes("|")) {
    const [sph, cyl] = powerKey.split("|");
    const norm = (v: string) => (v === "+0.00" || v === "-0.00" ? "0.00" : v);
    return `SPH ${norm(sph)} · CYL ${norm(cyl)}`;
  }
  return powerKey;
}

export function generateWithdrawalPdf(data: {
  username: string;
  withdrawnAt?: Date;
  items: WithdrawalPdfItem[];
  totalQuantity?: number;
  totalPrice?: number;
}): Buffer {
  const doc = new PDFKit({ size: "A4", margin: 20 });
  const buffers: Buffer[] = [];

  doc.on("data", (chunk) => buffers.push(chunk));
  doc.on("end", () => {});

  const pageWidth = doc.page.width;
  const margin = 20;
  const contentWidth = pageWidth - margin * 2;
  let y = margin;

  // Header bar
  doc.rect(0, 0, pageWidth, 20).fillColor("#1e40af").fill();
  y += 25;

  doc.fontSize(20).font("Helvetica-Bold").fillColor("#1e40af");
  doc.text("LENS LIST", margin, y + 5);

  // Meta
  const metaLines = [
    `User: ${data.username || "—"}`,
    `Date: ${data.withdrawnAt ? new Date(data.withdrawnAt).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—"}`,
    `Pairs: ${(data.totalQuantity ?? data.items.reduce((s, it) => s + it.quantity, 0)) / 2}`,
    data.totalPrice != null ? `Total: \u20B9${data.totalPrice.toFixed(2)}` : "",
  ].filter(Boolean);

  doc.fontSize(9).font("Helvetica").fillColor("#6b7280");
  metaLines.forEach((line, i) => {
    doc.text(line, pageWidth - margin - 150, y + 5 + i * 12, { width: 150, align: "right" });
  });

  y += 36;

  // Divider
  doc
    .strokeColor("#e5e7eb")
    .lineWidth(1)
    .moveTo(margin, y)
    .lineTo(pageWidth - margin, y)
    .stroke();
  y += 8;

  // Table
  const items = data.items || [];
  const rows: string[][] = items.map((it) => [
    it.coating || "—",
    LENS_TYPE_LABEL[it.lensType] || it.lensType || "—",
    formatPower(it.powerKey),
    it.fogMark || "—",
    String(it.quantity / 2),
    it.price != null ? `\u20B9${((it.price * it.quantity) / 2).toFixed(2)}` : "—",
  ]);

  doc.fontSize(10).font("Helvetica-Bold").fillColor("white");
  const startX = margin;
  const colWidths = [
    contentWidth * 0.18,
    contentWidth * 0.14,
    contentWidth * 0.22,
    contentWidth * 0.16,
    contentWidth * 0.08,
    contentWidth * 0.12,
  ];
  const colXs: number[] = [];
  let cx = startX;
  for (const w of colWidths) {
    colXs.push(cx);
    cx += w;
  }
  const headers = ["Coating", "Type", "Power", "Fog Mark", "Pairs", "Amount"];
  headers.forEach((header, i) => {
    doc.rect(colXs[i], y, colWidths[i], 10).fillColor("#1e40af").fill();
    doc.text(header, colXs[i] + colWidths[i] / 2, y + 5, { align: "center", width: colWidths[i] });
  });
  y += 10;

  doc.fontSize(10).font("Helvetica").fillColor("#111827");
  const rowHeight = 8;
  rows.forEach((row, rowIndex) => {
    const rowY = y + rowIndex * (rowHeight + 2);
    row.forEach((cell, colIndex) => {
      doc.text(cell, colXs[colIndex] + 2, rowY + 3, { width: colWidths[colIndex] - 4 });
    });
    doc.rect(colXs[0], rowY, contentWidth, rowHeight).strokeColor("#e5e7eb").stroke();
  });

  y += rows.length * (rowHeight + 2) + 10;

  // Footer
  const footerY = Math.max(y + 10, 280);
  doc
    .strokeColor("#e5e7eb")
    .lineWidth(1)
    .moveTo(margin, footerY)
    .lineTo(pageWidth - margin, footerY)
    .stroke();
  doc.font("Helvetica").fontSize(9).fillColor("#9ca3af");
  doc.text("Generated by KMJ Optical Warehouse", pageWidth / 2, footerY + 10, { align: "center" });

  doc.end();

  return Buffer.concat(buffers);
}
