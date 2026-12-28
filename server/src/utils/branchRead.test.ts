import { expect, it, vi } from "vitest";
import { ctx } from "./requestContext";
import { shareBranchRead } from "./branchRead";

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
