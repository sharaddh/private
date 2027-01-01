import PDFKit from "pdfkit";
import type { Prescription } from "@prisma/client";

type Rx = Pick<Prescription, "rightEye" | "leftEye" | "pd" | "pdLeft" | "pdRight">;
function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
function text(value: unknown) {
  return typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
}
function power(value: unknown) {
  const raw = text(value);
  if (!raw || !Number.isFinite(Number(raw))) return raw;
  return (Number(raw) > 0 ? "+" : "") + Number(raw).toFixed(2);
}
export function prescriptionRows(rx: Rx) {
  return (
    [
      ["Right (OD)", rx.rightEye],
      ["Left (OS)", rx.leftEye],
    ] as const
  ).flatMap(([side, raw]) => {
    const eye = record(raw);
    const dv = record(eye.dv),
      nv = record(eye.nv),
      single = record(eye.single ?? eye);
    const has = (row: Record<string, unknown>) =>
      ["sph", "cyl", "axis", "va", "add"].some((k) => text(row[k]));
    const paired = has(dv) || has(nv);
    const rows: [string, Record<string, unknown>][] = paired
      ? [
          ["DV", dv],
          ["NV", nv],
        ]
      : [["Rx", single]];
    const result = rows
      .filter(([, r]) => has(r))
      .map(([kind, r]) => [side, kind, power(r.sph), power(r.cyl), text(r.axis), text(r.va)]);
    const add = power(paired ? (dv.add ?? nv.add) : single.add);
    if (add) result.push([side, "ADD", add, "", "", ""]);
    return result;
  });
}

export async function generatePrescriptionPdf(
  rx: Rx,
  name: string,
  date: string,
  doctor?: string | null
) {
  const rows = prescriptionRows(rx);
  if (!rows.length) throw new Error("No prescription readings recorded");
  const doc = new PDFKit({ size: "A4", margin: 40, info: { Title: "KMJ Optical prescription" } });
  const pdf = new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.once("error", reject);
    doc.once("end", () => resolve(Buffer.concat(chunks)));
  });
  doc.registerFont(
    "Body",
    require.resolve("@expo-google-fonts/noto-sans-devanagari/400Regular/NotoSansDevanagari_400Regular.ttf")
  );
  doc.registerFont(
    "Bold",
    require.resolve("@expo-google-fonts/noto-sans-devanagari/700Bold/NotoSansDevanagari_700Bold.ttf")
  );
  doc.font("Bold").fillColor("#075e4e").fontSize(15).text("KMJ Optical");
  doc.fillColor("#142c33").fontSize(24).text("Eye prescription");
  doc.moveDown(0.6).fontSize(15).text(name);
  doc.font("Body").fontSize(12).text(date);
  if (doctor?.trim()) doc.text("Doctor: " + doctor.trim());
  let y = doc.y + 24;
  const widths = [110, 65, 86, 86, 72, 96];
  for (const [i, row] of [["Eye", "Type", "SPH", "CYL", "Axis", "Vision"], ...rows].entries()) {
    doc.font(i ? "Body" : "Bold").fontSize(12);
    const height = Math.max(
      36,
      ...row.map((v, j) => doc.heightOfString(v || "—", { width: widths[j] - 12 }) + 14)
    );
    doc.rect(40, y, 515, height).fill(i === 0 ? "#075e4e" : i % 2 ? "#f2f5f5" : "#ffffff");
    let x = 40;
    row.forEach((value, j) => {
      doc
        .fillColor(i ? "#142c33" : "#ffffff")
        .text(value || "—", x + 6, y + 7, { width: widths[j] - 12 });
      x += widths[j];
    });
    y += height;
  }
  const pd = [
    rx.pd && "Total " + rx.pd,
    rx.pdRight && "Right " + rx.pdRight,
    rx.pdLeft && "Left " + rx.pdLeft,
  ].filter(Boolean);
  if (pd.length)
    doc.font("Bold").text("PD (mm)    " + pd.join("     "), 40, y + 20, { width: 515 });
  doc.end();
  return pdf;
}
