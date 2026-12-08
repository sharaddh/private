import { config } from "dotenv";
import { PrismaClient } from "@prisma/client";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
config({ path: path.join(root, "server", ".env") });

const apply = process.argv.includes("--apply");
const databaseUrl =
  process.env.DATABASE_URL_UNPOOLED ||
  process.env.DIRECT_URL ||
  process.env.DATABASE_URL;

if (!databaseUrl) {
  console.error("[owner-branches] DATABASE_URL is not set");
  process.exit(1);
}

const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });

try {
  const owners = await prisma.user.findMany({
    where: { role: "owner" },
    select: {
      id: true,
      username: true,
      primaryBranchId: true,
      branches: { select: { id: true, name: true } },
    },
  });

  let changed = 0;

  for (const owner of owners) {
    const branchIds = owner.branches.map((branch) => branch.id);
    const target =
      owner.primaryBranchId && branchIds.includes(owner.primaryBranchId)
        ? owner.primaryBranchId
        : branchIds[0];

    if (!target) {
      console.log(
        `[owner-branches] ${owner.username}: no branch assigned; skipped`,
      );
      continue;
    }

    const extras = owner.branches.filter((branch) => branch.id !== target);
    const needsPrimaryUpdate = owner.primaryBranchId !== target;

    if (extras.length === 0 && !needsPrimaryUpdate) continue;

    const targetName =
      owner.branches.find((branch) => branch.id === target)?.name || target;
    console.log(
      `[owner-branches] ${owner.username}: keep ${targetName}, remove ${extras.length} branch link(s)`,
    );

    if (apply) {
      await prisma.user.update({
        where: { id: owner.id },
        data: {
          primaryBranchId: target,
          branches: { set: [{ id: target }] },
        },
      });
    }

    changed += 1;
  }

  console.log(
    apply
      ? `[owner-branches] applied changes to ${changed} owner(s)`
      : `[owner-branches] dry run: ${changed} owner(s) would change; pass --apply to write`,
  );
} finally {
  await prisma.$disconnect();
}
