import { beforeEach, expect, it, vi } from "vitest";
import { portalSessionEnd, requestOtp } from "./portalOtp";

const state = vi.hoisted(() => ({
  access: null as Record<string, unknown> | null,
  subscription: vi.fn(),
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
    customer: {
      findMany: () => [
        {
          id: "customer",
          name: "Test User",
          mobile: "9876543210",
          branchId: "store",
          branch: { name: "Main" },
          portalAccess: state.access,
        },
      ],
    },
    whatsAppPreference: { findFirst: () => null },
    $queryRaw: () => [{ id: "customer" }],
    whatsAppSubscription: { findUnique: state.subscription },
    whatsAppMessage: { create: () => ({ id: "id" }), update: vi.fn() },
    portalAccess: {
      createMany: ({ data }: { data: object }) => {
        state.access = { ...data, failures: 0 };
      },
      findUnique: () => state.access,
      updateMany: ({ data }: { data: object }) => {
        state.access = { ...state.access, ...data };
        return { count: 1 };
      },
    },
  },
}));

beforeEach(() => {
  state.access = null;
  state.send.mockClear();
  state.subscription.mockReset();
});
it("respects STOP even for a registered number", async () => {
  state.subscription.mockResolvedValue({ choice: "stop" });
  await expect(requestOtp("9876543210", "challenge")).rejects.toMatchObject({ statusCode: 403 });
  expect(state.send).not.toHaveBeenCalled();
});
it("clamps three calendar months to the last valid day", () => {
  expect(portalSessionEnd(new Date("2026-11-30T12:00Z")).toISOString()).toBe(
    "2027-02-28T12:00:00.000Z"
  );
});
it("releases the challenge and reports a failed WhatsApp submission", async () => {
  state.send.mockRejectedValueOnce(new Error("provider rejected"));
  await expect(requestOtp("9876543210", "challenge")).rejects.toMatchObject({ statusCode: 502 });
  expect(state.access?.challengeHash).toBeNull();
});
it("does not silently send a code for a different number", async () => {
  await expect(requestOtp("9876543211", "challenge")).rejects.toMatchObject({ statusCode: 404 });
  expect(state.send).not.toHaveBeenCalled();
});
it("refuses disabled profiles", async () => {
  state.access = { expiresAt: new Date(0), identityHash: "revoked" };
  await expect(requestOtp("9876543210", "challenge")).rejects.toMatchObject({ statusCode: 403 });
});
