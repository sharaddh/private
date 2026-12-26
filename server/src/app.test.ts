import { once } from "node:events";
import { it, expect } from "vitest";
import app from "./app";

it("serves a restrictive script policy and rejects invalid and oversized requests", async () => {
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing test port");
    const base = `http://127.0.0.1:${address.port}/api`;
    const health = await fetch(base + "/health");
    expect(health.status).toBe(200);
    expect(health.headers.get("content-security-policy")).toMatch(/script-src 'self';/);
    const post = (body: string) =>
      fetch(base + "/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      });
    expect((await post("{")).status).toBe(400);
    expect((await post(JSON.stringify({ data: "x".repeat(2 * 1024 * 1024) }))).status).toBe(413);
  } finally {
    server.close();
  }
});
