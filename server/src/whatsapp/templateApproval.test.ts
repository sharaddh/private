import { afterEach, describe, expect, it, vi } from "vitest";
import { verifyTemplateApproval } from "./templateApproval";

describe("WhatsApp template verification", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  it("checks Meta approval, language, category and numbered body parameters", async () => {
    vi.stubEnv("WHATSAPP_PROVIDER", "meta");
    vi.stubEnv("META_WABA_ID", "test-id");
    vi.stubEnv("META_ACCESS_TOKEN", "test-token");
    const data = [
      {
        name: "news",
        language: "en",
        status: "APPROVED",
        category: "MARKETING",
        components: [
          { type: "HEADER", format: "TEXT", text: "Shop" },
          { type: "BODY", text: "Hello {{1}}" },
        ],
      },
    ];
    const read = vi.fn(async () => ({ ok: true, json: async () => ({ data }) }));
    vi.stubGlobal("fetch", read);
    const verify = () => verifyTemplateApproval("news", "en", "marketing", "none", 1);
    await expect(verify()).resolves.toBeUndefined();
    await expect(verifyTemplateApproval("news", "hi", "marketing", "none", 1)).rejects.toThrow(
      /language/
    );
    await expect(verifyTemplateApproval("news", "en", "utility", "none", 1)).rejects.toThrow(
      /category/
    );
    await expect(verifyTemplateApproval("news", "en", "marketing", "none", 2)).rejects.toThrow(
      /parameters/
    );
    data[0].status = "PENDING";
    await expect(verify()).rejects.toThrow(/not approved/);
    read.mockRejectedValueOnce(new Error("private"));
    await expect(verify()).rejects.toThrow(/Could not verify/);
  });
});
