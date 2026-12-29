// Local fixture only. See docs/APPLICATION_TASKS.md for dependencies and data.
import { createRequire } from "node:module";
import { resolve } from "node:path";
import fs from "node:fs";
const env = process.env;
const port = Number(env.AUDIT_PORT || 45478);
if (
  !Number.isInteger(port) ||
  port < 1 ||
  port > 65535 ||
  !env.AUDIT_PASSWORD ||
  !env.AUDIT_USERNAME ||
  !env.AUDIT_CHROME
)
  throw new Error(
    "Set AUDIT_USERNAME, AUDIT_PASSWORD, and AUDIT_CHROME for a local test fixture",
  );
const require = createRequire(resolve(env.AUDIT_TOOLS || ".", "package.json"));
const { chromium } = require("playwright-core");
const axe = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const base = "http://127.0.0.1:" + port;
const response = await fetch(base + "/api/auth/login", {
  method: "POST",
  redirect: "error",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    username: env.AUDIT_USERNAME,
    password: env.AUDIT_PASSWORD,
  }),
});
if (!response.ok) throw new Error("Test login failed");
const { data: s } = await response.json();
if (!s.access || !s.branchId)
  throw new Error("An owner with an assigned test branch is required");
const chrome = await chromium.launch({ executablePath: env.AUDIT_CHROME });
const scans = [];
async function run(wh, width, auth) {
  const p = await chrome.newPage({
    viewport: { width, height: 860 },
    serviceWorkers: "block",
  });
  const req = [],
    errors = [];
  p.on("pageerror", () => errors.push("page error"));
  p.on("response", (r) => {
    if (r.status() >= 400)
      errors.push(
        r.status() +
          " " +
          new URL(r.url()).pathname.split("/").slice(0, 3).join("/"),
      );
  });
  await p.route("**/*", (r) => {
    let url = new URL(r.request().url());
    if (url.origin !== base) return r.abort();
    if (url.pathname.includes("/api/"))
      req.push(url.pathname.split("/").slice(0, 3).join("/"));
    return r.continue();
  });
  if (auth)
    await p.addInitScript(
      ({ s, width }) => {
        Object.assign(localStorage, {
          accessToken: s.access,
          wh_accessToken: s.access,
          currentBranchId: s.branchId,
          refreshToken: s.refresh,
          theme: width === 375 ? "dark" : "light",
        });
      },
      { s, width },
    );
  const pages = wh
    ? auth
      ? [
          "",
          "dashboard",
          "demand",
          "update-stock",
          "users",
          "users/new",
          "cart",
          "withdrawals",
          "fog-marks",
          "lens-stock",
          "missing",
        ]
      : ["login"]
    : auth
      ? [
          "",
          "customers",
          "customers/sample-1",
          "customers/sample-1/create-visit",
          "customers/sample-1/new-visit",
          "workspace",
          "orders",
          "bills",
          "payments",
          "collect?billId=b-1",
          "inventory",
          "inventory/scan/TEST-1",
          "inventory/withdraw",
          "inventory/withdraw/history",
          "inventory-v2",
          "delivery",
          "pickup",
          "reports",
          "settings",
          "communications",
          "cameras",
          "announcements",
          "visits",
          "prescriptions",
          "missing",
        ]
      : ["login", "staff-login", "owner-setup"];
  for (const path of pages) {
    req.length = errors.length = 0;
    await p.goto(base + (wh ? "/warehouse" : "") + "/#/" + path);
    await p.waitForTimeout(path === pages[0] ? 3500 : 600);
    if (path === pages[0]) {
      const stats = await p.evaluate(() => {
        const src = performance
          .getEntriesByType("resource")
          .filter((r) => r.name.includes(".js"));
        return [src.length, src.reduce((n, r) => n + r.decodedBodySize, 0)];
      });
      console.log(
        JSON.stringify({
          wh,
          width,
          auth,
          scripts: stats[0],
          decodedBytes: stats[1],
        }),
      );
      await p.evaluate(axe);
    }
    await p
      .waitForFunction(() => !!document.body.innerText.trim(), null, {
        timeout: 4500,
      })
      .catch(() => errors.push("empty screen"));
    if (auth && /#\/(staff-)?login/.test(p.url()))
      errors.push("unexpected login");
    const body = (await p.locator("body").innerText()).replace(/\s+/g, " ");
    if (
      body.includes("Could not load all records") ||
      body.includes("Report unavailable")
    )
      errors.push("data unavailable");
    const scan = await p.evaluate(async () => {
      const violations = await window.axe.run({
        runOnly: {
          type: "rule",
          values: [
            "button-name",
            "link-name",
            "label",
            "select-name",
            "image-alt",
            "aria-valid-attr-value",
            "aria-required-attr",
            "duplicate-id-aria",
          ],
        },
      });
      return {
        over: document.documentElement.scrollWidth - innerWidth,
        violations: violations.violations.map((v) => [v.id, v.nodes.length]),
      };
    });
    scans.push({
      wh,
      width,
      path,
      visible: !!body,
      req: [...req],
      errors: [...errors],
      ...scan,
    });
  }
  await p.close();
}
try {
  await Promise.all([
    run(false, 375, true),
    run(false, 1440, true),
    run(true, 375, true),
    run(true, 1440, true),
    run(false, 375, false),
    run(true, 375, false),
    run(true, 1440, false),
    run(false, 1440, false),
  ]);
} finally {
  await chrome.close();
}

for (const row of scans) {
  console.log(JSON.stringify(row));
  if (
    row.over > 0 ||
    row.errors.length ||
    row.violations.length ||
    !row.visible
  )
    process.exitCode = 1;
}
