import type { Prisma } from "@prisma/client";
import { AppError } from "../middleware/errorHandler";

export const catalogDefaults: Record<string, string[]> = {
  frameBrand: [],
  frameModel: [],
  frameSku: [],
  frameColors: [
    "Black",
    "Brown",
    "Tortoise",
    "Gold",
    "Silver",
    "Rose Gold",
    "Blue",
    "Grey",
    "Transparent",
  ],
  lensBrand: [],
  lensSku: [],
  lensDesigns: ["Distance vision", "Near vision", "Bifocal", "Progressive"],
  lensFeatures: ["Blue Cut", "Photochromic", "Anti-Glare"],
  lensIndexes: ["1.56", "1.60", "1.61", "1.67", "1.74"],
  lensCoatings: [
    "Hardcoat",
    "Anti-Glare",
    "Blue Cut",
    "Scratch Resistant",
    "UV Protection",
    "Photochromic",
    "Hydrophobic",
  ],
  lensLayers: ["2L", "4L", "6L", "8L", "10L", "12L"],
  accessoryNames: ["Cleaning Cloth", "Lens Spray", "Case", "Chain", "Screwdriver Kit", "Nose Pads"],
};
type Option = { field: string; value: string };
type Db = Prisma.TransactionClient;
type Settings = Prisma.JsonObject;
const tidy = (s: string) => s.trim().replace(/\s+/g, " ");
const key = (s: string) => tidy(s).toLowerCase();

function baseValues(settings: Settings, field: string): string[] {
  const list = settings[field];
  return Array.isArray(list)
    ? list.filter((s): s is string => typeof s === "string")
    : catalogDefaults[field];
}

export function mergeCatalog(
  settings: Settings,
  rows: Option[],
  fields = Object.keys(catalogDefaults)
) {
  const lists = new Map<string, Map<string, string>>();
  for (const field of fields) lists.set(field, new Map());
  const add = ({ field, value }: Option) => {
    const list = lists.get(field);
    const k = key(value);
    if (list && k && !list.has(k)) list.set(k, tidy(value));
  };
  for (const field of fields)
    for (const value of baseValues(settings, field)) add({ field, value });
  rows.forEach(add);
  const catalog = Object.fromEntries(
    [...lists].map(([field, list]) => [field, [...list.values()]])
  );
  catalog.lensLayers?.sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
  return catalog;
}

export async function getVisitCatalog(db: Db, branchId: string) {
  const branch = await db.branch.findUniqueOrThrow({
    where: { id: branchId },
    select: {
      settings: true,
      visitOptions: { select: { field: true, value: true }, orderBy: { value: "asc" } },
    },
  });
  return mergeCatalog(branch.settings as Settings, branch.visitOptions);
}

// Serialize edits within a branch, including two counters learning different spellings at once.
// NO KEY UPDATE allows concurrent inserts that reference this branch via a foreign key.
async function forEdit(tx: Db, branchId: string, fields: string[], values?: string[]) {
  const [branch] = await tx.$queryRaw<
    { settings: Settings }[]
  >`SELECT settings FROM "branches" WHERE "_id" = ${branchId} FOR NO KEY UPDATE`;
  if (!branch) throw new AppError(404, "Branch not found");
  const rows = await tx.visitOption.findMany({
    where: {
      branchId,
      field: { in: fields },
      // Learning a product only needs potential matches, even with thousands of SKUs.
      value: values ? { in: values, mode: "insensitive" } : undefined,
    },
    select: { field: true, value: true },
  });
  return { settings: branch.settings, rows, catalog: mergeCatalog(branch.settings, rows, fields) };
}

export async function saveVisitOptions(tx: Db, branchId: string, options: Option[]) {
  const fields = [...new Set(options.map((o) => o.field))];
  const { catalog } = await forEdit(
    tx,
    branchId,
    fields,
    options.map((o) => tidy(o.value))
  );
  const seen = new Map(fields.map((field) => [field, new Set(catalog[field].map(key))]));
  const additions = options.filter(({ field, value }) => {
    const list = seen.get(field)!;
    if (list.has(key(value))) return false;
    list.add(key(value));
    return true;
  });
  if (additions.length)
    await tx.visitOption.createMany({
      data: additions.map(({ field, value }) => ({ branchId, field, value: tidy(value) })),
      skipDuplicates: true,
    });
  return { created: additions.length > 0 };
}

export async function editVisitOption(
  tx: Db,
  branchId: string,
  { field, previous, value }: { field: string; previous: string; value?: string }
) {
  const { settings, rows, catalog } = await forEdit(tx, branchId, [field]);
  const oldKey = key(previous);
  if (!catalog[field].includes(previous))
    throw new AppError(409, "This option has changed. Reload the list.");
  const keep = (s: string) => key(s) !== oldKey;
  if (value && catalog[field].some((s) => keep(s) && key(s) === key(value)))
    throw new AppError(409, "That option already exists.");
  // A legacy option can be present both in the branch settings and in the learned list.
  const base = baseValues(settings, field);
  if (base.some((s) => !keep(s))) {
    const next = { ...settings, [field]: base.filter(keep) };
    await tx.branch.update({ where: { id: branchId }, data: { settings: next } });
  }
  const remove = rows.filter((r) => !keep(r.value)).map((r) => r.value);
  if (remove.length)
    await tx.visitOption.deleteMany({ where: { branchId, field, value: { in: remove } } });
  if (value) await tx.visitOption.create({ data: { branchId, field, value: tidy(value) } });
}
