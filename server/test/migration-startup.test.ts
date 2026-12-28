import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { prisma } from "../src/db/prisma";

const target = new URL(process.env.DATABASE_URL ?? "");
if (
  target.pathname !== "/kmj_tx_test" ||
  !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) ||
  target.searchParams.has("host")
) {
  throw new Error("Use a local disposable kmj_tx_test database for migration tests");
}

it("starts with a current migration history even while the deploy lock is held", async () => {
  const script = fileURLToPath(new URL("../../scripts/prisma-migrate.mjs", import.meta.url));
  await prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(72707369)`;
      const result = spawnSync(process.execPath, [script], {
        env: { ...process.env, DATABASE_URL_UNPOOLED: target.href },
        timeout: 9000,
        encoding: "utf8",
      });
      expect(result.error).toBeUndefined();
      expect(result.status).toBe(0);
      expect(result.stdout).toContain("migration history is current");
    },
    { timeout: 15000 }
  );
});
