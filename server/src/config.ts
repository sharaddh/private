process.env.TZ = process.env.TZ || "Asia/Kolkata";

import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const emptyToUndefined = (v: unknown) => (v === "" ? undefined : v);

const envSchema = z.object({
  PORT: z.preprocess(emptyToUndefined, z.coerce.number().int().positive()).default(4000),
  MONGO_URI: z.string().optional().default(""),
  DATABASE_URL: z.string().default(""),
  JWT_SECRET: z.string().default(""),
  JWT_ACCESS_EXPIRY: z.string().default("15m"),
  SYNC_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(30),
  JWT_REFRESH_EXPIRY: z.string().default("7d"),
  REDIS_REQUIRED: z.enum(["true", "false", "1", "0"]).default("false"),
  REDIS_URL: z.string().default(""),
  WAREHOUSE_DB_NAME: z.string().default("kmj_warehouse"),
  NODE_ENV: z.string().default("development"),
  CORS_ORIGINS: z.string().default(""),
  CLIENT_APP_URL: z.string().default(""),
  WAREHOUSE_APP_URL: z.string().default(""),
  RATE_LIMIT_WINDOW_MS: z
    .preprocess(emptyToUndefined, z.coerce.number().int().positive())
    .default(60000),
  RATE_LIMIT_MAX: z.preprocess(emptyToUndefined, z.coerce.number().int().positive()).default(500),
  AUTH_RATE_LIMIT_MAX: z
    .preprocess(emptyToUndefined, z.coerce.number().int().positive())
    .default(20),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  ENABLE_CLUSTER: z.string().default("false"),
  CLUSTER_WORKERS: z.preprocess(emptyToUndefined, z.coerce.number().int().min(0)).default(0),
  MAINTENANCE_MODE: z.string().default("false"),
  MAINTENANCE_RETRY_AFTER: z
    .preprocess(emptyToUndefined, z.coerce.number().int().positive())
    .default(120),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
  console.error(`[CONFIG] Invalid environment configuration:\n${issues}`);
  process.exit(1);
}

const env = parsed.data;

export const PORT = env.PORT;
export const MONGO_URI = env.MONGO_URI;
export const DATABASE_URL = env.DATABASE_URL;
export const JWT_SECRET = env.JWT_SECRET;
export const JWT_ACCESS_EXPIRY = env.JWT_ACCESS_EXPIRY;
export const JWT_REFRESH_EXPIRY = env.JWT_REFRESH_EXPIRY;
export const SYNC_RETENTION_DAYS = env.SYNC_RETENTION_DAYS;
export const REDIS_URL = env.REDIS_URL;
export const WAREHOUSE_DB_NAME = env.WAREHOUSE_DB_NAME;
export const NODE_ENV = env.NODE_ENV;
export const LOG_LEVEL = env.LOG_LEVEL;
export const CORS_ORIGINS = env.CORS_ORIGINS
  ? env.CORS_ORIGINS.split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  : [
      "https://kmjoptical.onrender.com",
      "http://localhost:5173",
      "http://localhost:4000",
      "http://localhost:5174",
      "https://kmj-m9aq.onrender.com",
    ];

export const RATE_LIMIT_WINDOW_MS = env.RATE_LIMIT_WINDOW_MS;
export const RATE_LIMIT_MAX = env.RATE_LIMIT_MAX;
export const AUTH_RATE_LIMIT_MAX = env.AUTH_RATE_LIMIT_MAX;

/**
 * Public URLs of the separately deployed frontends.
 * Used as a fallback when the API service is built without the web app
 * bundles, so `https://<api-host>/` still lands the user on a working app.
 * Set to "none"/"off" to disable the fallback.
 */
const normalizeAppUrl = (raw: string, fallback: string): string => {
  const value = (raw || fallback).trim();
  if (!value || /^(none|off|disabled|false)$/i.test(value)) return "";
  return value.replace(/\/+$/, "");
};

export const CLIENT_APP_URL = normalizeAppUrl(
  env.CLIENT_APP_URL,
  "https://kmjoptical.onrender.com"
);
export const WAREHOUSE_APP_URL = normalizeAppUrl(
  env.WAREHOUSE_APP_URL,
  "https://kmj-m9aq.onrender.com"
);

export const ENABLE_CLUSTER = env.ENABLE_CLUSTER === "true" || env.ENABLE_CLUSTER === "1";
export const CLUSTER_WORKERS = env.CLUSTER_WORKERS || 0;

/**
 * Set by the egress cutover job to pause writes while the database is moved.
 * Accepts 1/true/yes/on (case-insensitive); anything else keeps normal traffic.
 */
export const MAINTENANCE_MODE = /^(1|true|yes|on)$/i.test(env.MAINTENANCE_MODE.trim());
export const MAINTENANCE_RETRY_AFTER = env.MAINTENANCE_RETRY_AFTER;

export const isProduction = env.NODE_ENV === "production";

export const REDIS_REQUIRED =
  (isProduction && ENABLE_CLUSTER) || ["true", "1"].includes(env.REDIS_REQUIRED);
if (REDIS_REQUIRED && !REDIS_URL) throw new Error("Redis is required but REDIS_URL is missing");

if (isProduction) {
  const missing = [
    { name: "JWT_SECRET", value: env.JWT_SECRET },
    { name: "DATABASE_URL", value: env.DATABASE_URL },
  ].filter((r) => !r.value);
  if (missing.length > 0) {
    console.error(
      `[CONFIG] Missing required environment variables in production: ${missing.map((m) => m.name).join(", ")}`
    );
    process.exit(1);
  }
}
