import { afterEach, describe, expect, it, vi } from "vitest";
import { WHATSAPP_EVENTS } from "./types";
import plans from "./portalTemplates.json";
import { LOGIN_TEMPLATE, verifyTemplateApproval } from "./templateApproval";
import { MetaWhatsAppCloudProvider } from "./meta.provider";
import { generateBillPdf } from "../utils/pdf";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
function meta() {
  for (const key of ["META_WABA_ID", "META_PHONE_NUMBER_ID", "META_ACCESS_TOKEN"])
    vi.stubEnv(key, "test");
  vi.stubEnv("WHATSAPP_PROVIDER", "meta");
}
describe("KMJ portal messages", () => {
  it.each(WHATSAPP_EVENTS)(
    "matches $key to the approved field order and a public, static portal URL",
    async (ev) => {
      meta();
      const plan = plans[ev.key];
      expect(plan.samples).toHaveLength(ev.parameters.length);
      expect(plan.url).toBe("https://kmjoptical.onrender.com/?portal=1");
      const button = { type: "URL", url: plan.url, text: plan.button };
      const t = {
        status: "APPROVED",
        language: "en",
        category: ev.category.toUpperCase(),
        name: plan.name,
        components: [
          plan.header === "DOCUMENT"
            ? { type: "HEADER", format: "DOCUMENT" }
            : { type: "HEADER", format: "TEXT", text: plan.header },
          { type: "BODY", text: plan.body },
          { type: "FOOTER", text: plan.footer },
          { type: "BUTTONS", buttons: [button] },
        ],
      };
      vi.stubGlobal("fetch", async () => Response.json({ data: [t] }));
      const verify = () =>
        verifyTemplateApproval(plan.name, "en", ev.category, ev.headerType, ev.parameters.length);
      await expect(verify()).resolves.toBeUndefined();
      button.url = "https://example.com/";
      await expect(verify()).rejects.toThrow(/portal button/);
    }
  );
  it("checks the OTP template and sends a matching copy button", async () => {
    meta();
    const footer = { type: "FOOTER", code_expiration_minutes: 5 };
    const t = {
      name: LOGIN_TEMPLATE,
      status: "APPROVED",
      language: "en",
      category: "AUTHENTICATION",
      components: [
        { type: "BODY", text: "{{1}} is your verification code." },
        footer,
        {
          type: "BUTTONS",
          buttons: [
            {
              type: "URL",
              url: "https://www.whatsapp.com/otp/code/?otp_type=COPY_CODE&code=otp{{1}}",
            },
          ],
        },
      ],
    };
    vi.stubGlobal("fetch", async () => Response.json({ data: [t] }));
    const verify = () => verifyTemplateApproval(LOGIN_TEMPLATE, "en", "authentication", "none", 1);
    await expect(verify()).resolves.toBeUndefined();
    footer.code_expiration_minutes = 15;
    await expect(verify()).rejects.toThrow(/five-minute/);
    const send = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({ messages: [{ id: "sample" }] })
    );
    vi.stubGlobal("fetch", send);
    await new MetaWhatsAppCloudProvider().sendTemplate({
      to: "sample",
      bodyParameters: ["123456"],
      languageCode: "en",
      templateName: LOGIN_TEMPLATE,
      idempotencyKey: "test",
    });
    const payload = JSON.parse(String(send.mock.calls[0][1].body));
    expect(payload.template.components).toEqual([
      { type: "body", parameters: [{ type: "text", text: "123456" }] },
      {
        type: "button",
        sub_type: "url",
        index: "0",
        parameters: [{ type: "text", text: "123456" }],
      },
    ]);
  });
  it("produces a complete multi-page PDF before upload", async () => {
    const pdf = await generateBillPdf(
      {
        billNumber: "TEST",
        items: Array.from({ length: 48 }, () => ({
          description: "Optical frame",
          quantity: 1,
          unitPrice: 20,
        })),
        totalAmount: 960,
      },
      { name: "आशा शर्मा" },
      { shopName: "KMJ Optical" }
    );
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
    expect(pdf.subarray(-10).toString()).toContain("%%EOF");
    expect(pdf.toString("latin1").match(/\/Type \/Page\b/g)?.length).toBeGreaterThan(1);
  });
});
