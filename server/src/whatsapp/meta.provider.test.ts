import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MetaWhatsAppCloudProvider } from "./meta.provider";

const provider = new MetaWhatsAppCloudProvider();
const input = {
  to: "test",
  templateName: "example",
  languageCode: "en",
  bodyParameters: [],
  idempotencyKey: "example",
};

beforeEach(() => {
  vi.stubEnv("META_ACCESS_TOKEN", "test");
  vi.stubEnv("META_PHONE_NUMBER_ID", "test");
  vi.stubGlobal("fetch", vi.fn());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it.each([
  [131030, "recipient_ineligible"],
  [132001, "template_unavailable"],
  [133010, "account_unregistered"],
  [190, "invalid_credentials"],
] as const)("records Meta rejection %i without retrying", async (code, classification) => {
  vi.mocked(fetch).mockResolvedValue(Response.json({ error: { code } }, { status: 400 }));
  await expect(provider.sendTemplate(input)).rejects.toMatchObject({
    classification,
    submissionUnknown: false,
    retryable: false,
    safeToRetry: false,
  });
});

it("allows retry after explicit rate limiting", async () => {
  vi.mocked(fetch).mockResolvedValue(Response.json({ error: { code: 130429 } }, { status: 429 }));
  await expect(provider.sendTemplate(input)).rejects.toMatchObject({
    submissionUnknown: false,
    retryable: true,
    safeToRetry: true,
  });
});

it("prevents replay after an ambiguous gateway response or missing message ID", async () => {
  vi.mocked(fetch)
    .mockResolvedValueOnce(new Response("", { status: 502 }))
    .mockResolvedValueOnce(Response.json({}));
  for (let i = 0; i < 2; i++) {
    await expect(provider.sendTemplate(input)).rejects.toMatchObject({
      submissionUnknown: true,
      safeToRetry: false,
    });
  }
});

it("allows retry if only the file upload failed", async () => {
  vi.mocked(fetch).mockRejectedValue(new TypeError("offline"));
  await expect(
    provider.sendDocumentTemplate({
      ...input,
      document: {
        buffer: Buffer.from("sample"),
        filename: "test.pdf",
        mimeType: "application/pdf",
      },
    })
  ).rejects.toMatchObject({
    classification: "media_upload_failed",
    retryable: true,
    submissionUnknown: false,
  });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("treats a dropped response body as uncertain", async () => {
  const response = new Response();
  vi.spyOn(response, "text").mockRejectedValue(new TypeError("disconnected"));
  vi.mocked(fetch).mockResolvedValue(response);
  await expect(provider.sendTemplate(input)).rejects.toMatchObject({
    classification: "transient_network",
    submissionUnknown: true,
    safeToRetry: false,
  });
});
