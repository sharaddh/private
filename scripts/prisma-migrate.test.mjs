import assert from "node:assert/strict";
import test from "node:test";
import { migrationUrl } from "./migration-url.mjs";

test("corrects a pooled Neon migration URL without changing the runtime URL", () => {
  const pooled =
    "postgresql://user:p%40ss@ep-shop-123-pooler.c-8.us-east-2.aws.neon.tech:5432/orders?sslmode=require&channel_binding=require&schema=app&pgbouncer=true";
  const env = Object.freeze({ DATABASE_URL: pooled, DATABASE_URL_UNPOOLED: pooled });
  assert.equal(
    migrationUrl(env),
    "postgresql://user:p%40ss@ep-shop-123.c-8.us-east-2.aws.neon.tech:5432/orders?sslmode=require&channel_binding=require&schema=app",
  );
});

test("respects explicit direct URLs and supports DATABASE_URL alone", () => {
  const pooled = "postgres://ep-shop-123-pooler.us-east-2.aws.neon.tech/shop";
  const direct = "postgres://ep-shop-123.us-east-2.aws.neon.tech/shop";
  const override = "postgres://localhost:5432/other";
  assert.equal(migrationUrl({ DATABASE_URL: pooled }), direct);
  assert.equal(
    migrationUrl({ DATABASE_URL: pooled, DIRECT_URL: override }),
    override,
  );
  assert.equal(
    migrationUrl({ DATABASE_URL_UNPOOLED: direct, DIRECT_URL: override }),
    direct,
  );
});

test("leaves other providers and absent settings alone", () => {
  for (const value of [
    "postgres://ep-shop-pooler.example.net/db",
    "postgres://ep-shop-pooler.aws.neon.tech.example.net/db",
    "postgres://localhost:5432/ep-shop-pooler.aws.neon.tech",
    "postgres://user:pass@localhost/db?pgbouncer=true",
    undefined,
  ]) {
    assert.equal(migrationUrl({ DATABASE_URL: value }), value);
  }
});
