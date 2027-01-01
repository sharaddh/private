import { expect, it } from "vitest";
import { mergeCatalog } from "./visitCatalog";
import {
  createOptionSchema,
  editOptionSchema,
  transactionSchema,
} from "../validators/workspace.validator";

it("merges branch defaults with learned entries and honors an empty custom list", () => {
  const catalog = mergeCatalog({ frameColors: ["Blue"], lensFeatures: [], shopName: "Private" }, [
    { field: "frameColors", value: "blue " },
    { field: "frameColors", value: "Forest   Green" },
    { field: "frameBrand", value: "Knighhorse" },
    { field: "frameBrand", value: " knighhorse " },
    { field: "lensLayers", value: "3L" },
    { field: "unknown", value: "ignored" },
  ]);
  expect(catalog.frameColors).toEqual(["Blue", "Forest Green"]);
  expect(catalog.frameBrand).toEqual(["Knighhorse"]);
  expect(catalog.lensFeatures).toEqual([]);
  expect(catalog.lensCoatings).toContain("Hardcoat");
  expect(catalog.lensLayers.slice(0, 3)).toEqual(["2L", "3L", "4L"]);
  expect(catalog).not.toHaveProperty("shopName");
  expect(catalog).not.toHaveProperty("unknown");
});
it("allows only product fields and ignores client supplied branch ids", () => {
  const item = { field: "frameBrand", value: "  KMJ   Optics  ", branchId: "other" };
  expect(createOptionSchema.parse(item)).toEqual({ field: "frameBrand", value: "KMJ Optics" });
  expect(editOptionSchema.parse({ field: "frameBrand", previous: "Brand" })).toEqual({
    field: "frameBrand",
    previous: "Brand",
  });
  for (const invalid of [
    { field: "adminWhatsApp" },
    { field: "__proto__" },
    { value: " " },
    { field: "lensDesigns", value: "a".repeat(61) },
  ]) {
    expect(createOptionSchema.safeParse({ ...item, ...invalid }).success).toBe(false);
    expect(editOptionSchema.safeParse({ ...item, previous: "Old", ...invalid }).success).toBe(
      false
    );
  }
});
it("validates layer counts at checkout and in both catalog writes", () => {
  const details = (layers: string, coating = "AR") => ({
    order: { lensDetails: [{ layers, coating, brand: "Lens", design: "Bifocal", eye: "Both" }] },
  });
  for (const value of ["10", "10L", "10 layers", "10l coating"]) {
    const option = { field: "lensLayers", value };
    expect(createOptionSchema.parse(option).value).toBe("10L");
    expect(editOptionSchema.parse({ ...option, previous: "3L" }).value).toBe("10L");
    expect(transactionSchema.parse(details(value)).order?.lensDetails?.[0].layers).toBe("10L");
  }
  expect(
    transactionSchema.parse(details("2L", "Hard coat")).order?.lensDetails?.[0].layers
  ).toBeUndefined();
  for (const value of ["-3", "2.5", "0", "10.0L", "free text"]) {
    expect(transactionSchema.safeParse(details(value)).success).toBe(false);
    expect(createOptionSchema.safeParse({ field: "lensLayers", value }).success).toBe(false);
  }
});
