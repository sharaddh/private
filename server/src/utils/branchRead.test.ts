import { expect, it, vi } from "vitest";
import { ctx } from "./requestContext";
import { shareBranchRead, shareWarehouseRead } from "./branchRead";

it("shares only pending reads with matching branches and arguments", async () => {
  const read = vi.fn(async (page: number) => page);
  const shared = shareBranchRead(read);
  const get = (branchId: string, page = 1) => ctx.run({ branchId }, () => shared(page));
  await Promise.all([get("a"), get("a"), get("b"), get("a", 2)]);
  expect(read).toHaveBeenCalledTimes(3);
  await get("a");
  expect(read).toHaveBeenCalledTimes(4);
  expect(() => shared(1)).toThrow("Missing branch scope");
});

it("keeps warehouse views separate and retries failed reads", async () => {
  const read = vi
    .fn(async (summary: boolean) => summary)
    .mockRejectedValueOnce(new Error("offline"));
  const get = shareWarehouseRead(read);
  const first = get(true);
  expect(get(true)).toBe(first);
  await expect(get(false)).resolves.toBe(false);
  await expect(first).rejects.toThrow("offline");
  await expect(get(true)).resolves.toBe(true);
  expect(read).toHaveBeenCalledTimes(3);
});
