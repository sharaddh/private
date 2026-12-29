import { expect, it, vi } from "vitest";
import { portalSessionEnd, requestOtp, verifyOtp } from "./portalOtp";

const state = vi.hoisted(() => ({
  access: null as Record<string, unknown> | null,
  send: vi.fn().mockResolvedValue({ providerMessageId: "message" }),
}));
vi.mock("./config", () => ({
  getWhatsAppConfig: () => ({ provider: "meta", sendEnabled: true, defaultCountryCode: "91" }),
  isMetaConfigured: () => true,
}));
vi.mock("./configBranch", () => ({ getConfigBranchId: () => "store" }));
vi.mock("./provider-factory", () => ({
  getWhatsAppProvider: () => ({ sendTemplate: state.send }),
}));
vi.mock("../db/prisma", () => ({
  prisma: {
    whatsAppSetting: { findUnique: () => ({ portalOtpEnabled: true, sendEnabled: true }) },
    whatsAppPreference: {
      findMany: () => [
        {
          transactionalConsent: true,
          consentStatus: "opted_in",
          phoneValidationStatus: "valid",
          branchId: "store",
          customer: {
            id: "customer",
            name: "Test User",
            mobile: "9876543210",
            branchId: "store",
            branch: { isActive: true },
            portalAccess: state.access,
          },
        },
      ],
    },
    $queryRaw: () => [],
    whatsAppSubscription: { findUnique: () => null },
    whatsAppMessage: { create: () => ({ id: "id" }), update: vi.fn() },
    portalAccess: {
      createMany: ({ data }: { data: object }) => {
        state.access = { ...data, failures: 0 };
      },
      findUnique: () => state.access,
      findFirst: () =>
        state.access?.challengeHash
          ? { ...state.access, customer: { mobile: "9876543210" } }
          : null,
      updateMany: ({ data }: { data: object }) => {
        state.access = { ...state.access, ...data };
        return { count: 1 };
      },
    },
  },
}));

it("clamps three calendar months to the last valid day", () => {
  expect(portalSessionEnd(new Date("2026-11-30T12:00Z")).toISOString()).toBe(
    "2027-02-28T12:00:00.000Z"
  );
});
it("allows first login with a matching name and consumes the WhatsApp code once", async () => {
  await requestOtp("Wrong", "9876543210", "challenge");
  expect(state.send).not.toHaveBeenCalled();
  await requestOtp("test  user", "9876543210", "challenge");
  const code = state.send.mock.calls[0][0].bodyParameters[0];
  expect(code).toMatch(/^\d{6}$/);
  await expect(verifyOtp("challenge", "000000")).rejects.toThrow(/Invalid/);
  const result = await verifyOtp("challenge", code);
  expect(result.sessionEnd.getTime()).toBeGreaterThan(Date.now() + 88 * 86400000);
  await expect(verifyOtp("challenge", code)).rejects.toThrow(/Invalid/);
});
