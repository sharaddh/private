import communications from "./communications";
import express, { type RequestHandler } from "express";
import type { Server } from "node:http";
import { once } from "node:events";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { signAccess } from "../utils/jwt";
import branches from "./branches";
import cameras from "./cameras";
import customers from "./customers";
import warehouse from "./warehouse";
import workspace from "./workspace";

// Exercise the real router and auth chain, stopping before any controller I/O.
vi.mock("../middleware/asyncHandler", () => ({
  asyncHandler: (): RequestHandler => (_req, res) => res.sendStatus(204),
}));
vi.mock("../utils/jwt", async () => {
  const jwt = await import("jsonwebtoken");
  const key = "rbac-test-only";
  return {
    signAccess: (payload: object) => jwt.default.sign(payload, key),
    verifyToken: (token: string) => jwt.default.verify(token, key),
  };
});

let server: Server;
let base: string;
beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use(
    "/api/communications",
    (req, _res, next) => {
      if (req.query.noBranch !== "1") Object.assign(req, { branchId: "test-branch" });
      next();
    },
    communications
  );
  app.use("/api/branches", branches);
  app.use("/api/cameras", cameras);
  app.use("/api/customers", customers);
  app.use("/api/warehouse", warehouse);
  app.use("/api/workspace", workspace);
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing test port");
  base = `http://127.0.0.1:${address.port}/api`;
});
afterAll(() => {
  server.close();
});

async function status(route: string, role?: string) {
  const [method, path] = route.split(" ");
  const response = await fetch(base + path + "?scope=warehouse&role=owner", {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(role ? { Authorization: "Bearer " + signAccess({ sub: "test", role }) } : {}),
    },
    body:
      method === "GET"
        ? undefined
        : JSON.stringify({
            ...(path === "/workspace/options"
              ? { field: "frameBrand", previous: "Existing", value: "New" }
              : {}),
            name: "Test",
            code: "T",
            dbName: "test",
            ownerUsername: "test",
            ownerPassword: "test-password",
          }),
  });
  await response.text();
  return response.status;
}

it.each([
  "PUT /workspace/options",
  "GET /communications/status",
  "GET /communications/bills/id/balance-reminder",
  "POST /communications/bills/id/balance-reminder",
  "GET /communications/customers/id/reminders",
  "POST /communications/customers/id/reminders",
  "GET /communications/audit",
  "POST /branches",
  "PUT /branches/id",
  "DELETE /branches/id",
  "GET /cameras",
  "GET /cameras/id",
  "GET /cameras/id/status",
  "POST /cameras",
  "PATCH /cameras/id",
  "DELETE /cameras/id",
  "DELETE /customers/id",
  ...[
    "GET inventory/stats",
    "GET inventory",
    "GET lens-stock",
    "POST lens-stock",
    "GET lens-stock/id",
    "PUT lens-stock/id",
    "DELETE lens-stock/id",
    "PUT lens-stock/id/quantity",
    "PUT lens-stock/id/quantities",
    "POST inventory",
    "GET inventory/list",
    "GET inventory/id",
    "PUT inventory/id",
    "DELETE inventory/id",
    "PUT inventory/id/stock",
    "GET demands",
    "POST demands",
    "GET demands/id",
    "PUT demands/id",
    "POST demands/id/send",
    "POST demands/id/close",
    "DELETE demands/id",
  ].map((route) => route.replace(" ", " /warehouse/")),
])("restricts %s to owners", async (route) => {
  expect(await status(route)).toBe(401);
  expect(await status(route, "staff")).toBe(403);
  expect(await status(route, "warehouse")).toBe(403);
  expect(await status(route, "owner")).toBe(204);
});

it("allows staff and owners to view warehouse lens stock", async () => {
  const route = "GET /warehouse/lens-stock/list";
  expect(await status(route)).toBe(401);
  expect(await status(route, "warehouse")).toBe(403);
  expect(await status(route, "staff")).toBe(204);
  expect(await status(route, "owner")).toBe(204);
});

it.each(["GET /workspace/catalog", "POST /workspace/options"])(
  "allows staff and owners to use visit suggestions via %s",
  async (route) => {
    expect(await status(route)).toBe(401);
    expect(await status(route, "warehouse")).toBe(403);
    expect(await status(route, "staff")).toBe(204);
    expect(await status(route, "owner")).toBe(204);
  }
);

it("rejects access to WhatsApp activity without a resolved branch", async () => {
  for (const path of ["billing", "status", "logs", "campaigns"]) {
    const response = await fetch(base + "/communications/" + path + "?noBranch=1", {
      headers: { Authorization: "Bearer " + signAccess({ sub: "test", role: "owner" }) },
    });
    expect(response.status).toBe(400);
  }
});
