import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { migrationUrl } from "./migration-url.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const serverDir = path.join(root, "server");
const schema = path.join(serverDir, "prisma", "schema.prisma");
const require = createRequire(path.join(serverDir, "package.json"));
const prismaCli = require.resolve("prisma/build/index.js");

const env = { ...process.env, PRISMA_HIDE_UPDATE_MESSAGE: "1" };
const url = migrationUrl(env);
if (url) env.DATABASE_URL = url;

function migrate(command) {
  return spawnSync(
    process.execPath,
    [prismaCli, "migrate", command, "--schema", schema],
    { cwd: serverDir, env, stdio: "inherit" },
  ).status;
}

// Avoid competing for the deploy lock on ordinary restarts. Pending migrations
// or an inconclusive check still require a successful, locked deploy.
if (migrate("status") === 0) {
  console.log("[migrate] migration history is current");
  process.exit(0);
}

for (let attempt = 1; attempt <= 3; attempt += 1) {
  const status = migrate("deploy") ?? 1;
  if (status === 0 || attempt === 3) process.exit(status);
  const delay = 5000 * attempt;
  console.error(`[migrate] attempt ${attempt} failed; retrying in ${delay}ms`);
  await new Promise((resolve) => setTimeout(resolve, delay));
}
