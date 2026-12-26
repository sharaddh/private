import express from "express";
import helmet from "helmet";
import cors from "cors";
import compression from "compression";
import path from "path";
import fs from "fs";
import rateLimit from "express-rate-limit";
import { pinoHttp } from "pino-http";
import {
  CORS_ORIGINS,
  REDIS_REQUIRED,
  RATE_LIMIT_WINDOW_MS,
  RATE_LIMIT_MAX,
  AUTH_RATE_LIMIT_MAX,
  NODE_ENV,
  CLIENT_APP_URL,
  WAREHOUSE_APP_URL,
} from "./config";
import { isConnected } from "./services/cache";
import routes from "./routes";
import { audit } from "./middleware/audit";
import { errorHandler } from "./middleware/errorHandler";
import { requestId } from "./middleware/requestId";
import { requestMetrics } from "./middleware/requestMetrics";
import { maintenance } from "./middleware/maintenance";
import { createRateLimitStore } from "./middleware/rateLimitStore";
import webhooks from "./routes/webhooks";
import { verifyToken } from "./utils/jwt";
import { pinoLogger, logger } from "./utils/logger";
import { resolveSpaRoute, isAssetPath } from "./utils/spaFallback";

const app = express();

app.set("trust proxy", 1);
app.set("x-powered-by", false);

app.use(requestId);

if (NODE_ENV !== "test") {
  app.use(
    pinoHttp({
      logger: pinoLogger,
      genReqId: (req) => req.headers["x-request-id"] as string,
      customLogLevel: (_req, res, err) => {
        if (err || res.statusCode >= 500) return "error";
        if (res.statusCode >= 400) return "warn";
        return "info";
      },
      customSuccessMessage: (req, res) => `${req.method} ${req.url} -> ${res.statusCode}`,
      customErrorMessage: (req, res, err) =>
        `${req.method} ${req.url} -> ${res.statusCode}: ${err.message}`,
      autoLogging: {
        ignore: (req) => req.url?.startsWith("/api/health") || req.url?.startsWith("/api/ready"),
      },
    })
  );
}

app.disable("x-powered-by");
app.use(requestMetrics);
app.use((_req, res, next) => {
  res.setHeader("Permissions-Policy", "camera=(self), microphone=(), geolocation=()");
  next();
});

const mediaOrigins = [process.env.VITE_HLS_URL, process.env.VITE_API_URL]
  .filter((url): url is string => !!url && /^https?:\/\//i.test(url))
  .map((url) => new URL(url).origin);
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", "data:", "https://fonts.gstatic.com"],
        imgSrc: ["'self'", "data:", "blob:", ...mediaOrigins],
        connectSrc: ["'self'", ...mediaOrigins],
        mediaSrc: ["'self'", "blob:", ...mediaOrigins],
        workerSrc: ["'self'", "blob:"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: NODE_ENV === "production" ? [] : null,
      },
    },
    crossOriginResourcePolicy: { policy: "same-site" },
  })
);
app.use(
  cors({
    origin: CORS_ORIGINS,
    credentials: true,
    exposedHeaders: ["ETag"],
  })
);
app.use(compression({ level: 6, threshold: 1024 }));

// Database cutover guard: while enabled, every /api route returns a retryable
// 503 so no writes (including provider webhooks) land in the old database
// mid-move. /api/health and /api/ready stay reachable for deploy verification.
app.use("/api", maintenance);

app.use("/api", (req, res, next) => {
  if (REDIS_REQUIRED && !isConnected() && !["/ready", "/health"].includes(req.path)) {
    res.status(503).json({ success: false, message: "Service temporarily unavailable" });
    return;
  }
  next();
});
app.use("/api/webhooks", webhooks);

const keyGenerator = (req: express.Request): string => {
  const header = req.headers.authorization;
  if (header?.startsWith("Bearer ")) {
    try {
      const payload = verifyToken<{ sub?: string }>(header.slice(7));
      if (payload?.sub) return `user:${payload.sub}`;
    } catch {
      // invalid/expired token - fall through to IP-based key
    }
  }
  return req.ip || "unknown";
};

// Global limit: per authenticated user, otherwise per IP. Redis-backed so the
// limit is consistent across all instances behind a load balancer.
app.use(
  rateLimit({
    windowMs: RATE_LIMIT_WINDOW_MS,
    max: RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator,
    store: createRateLimitStore("rl:global"),
  })
);

// Stricter limit for auth endpoints to prevent brute-force login attempts.
app.use(
  "/api/auth",
  rateLimit({
    windowMs: RATE_LIMIT_WINDOW_MS,
    max: AUTH_RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => req.ip || "unknown",
    skipSuccessfulRequests: false,
    store: createRateLimitStore("rl:auth"),
  })
);

app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: false, limit: "64kb", parameterLimit: 200 }));
app.use(audit);
app.use("/api", routes);

app.get("/favicon.ico", (_req, res) => res.status(204).end());

function findDistPath(candidates: string[], label: string): string {
  logger.info(`[DIST] Searching for ${label}...`);
  for (const p of candidates) {
    logger.info(`[DIST]   Checking: ${p} -> ${fs.existsSync(p) ? "FOUND" : "missing"}`);
    if (fs.existsSync(p)) return p;
  }
  logger.warn(`[DIST] ${label} not found in any candidate path`);
  return "";
}

function isAssetRequest(reqPath: string): boolean {
  return isAssetPath(reqPath);
}

function sendSpaIndex(res: express.Response, indexPath: string): void {
  res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
  res.sendFile(indexPath);
}

logger.info(`[BOOT] __dirname=${__dirname}, cwd=${process.cwd()}, platform=${process.platform}`);

const clientDistCandidates = [
  path.resolve(__dirname, "../../client/dist"),
  path.resolve(__dirname, "../client/dist"),
  path.resolve(process.cwd(), "client/dist"),
  path.resolve(process.cwd(), "../client/dist"),
  path.resolve(process.cwd(), "../../client/dist"),
];
const distPath = findDistPath(clientDistCandidates, "client/dist");
const distIndex = distPath ? path.join(distPath, "index.html") : "";

const warehouseDistCandidates = [
  path.resolve(__dirname, "../../warehouse/dist"),
  path.resolve(__dirname, "../warehouse/dist"),
  path.resolve(process.cwd(), "warehouse/dist"),
  path.resolve(process.cwd(), "../warehouse/dist"),
  path.resolve(process.cwd(), "../../warehouse/dist"),
  path.join(__dirname, "..", "..", "warehouse", "dist"),
];
const warehouseDistPath = findDistPath(warehouseDistCandidates, "warehouse/dist");
const warehouseIndex = warehouseDistPath ? path.join(warehouseDistPath, "index.html") : "";

if (warehouseDistPath && fs.existsSync(warehouseIndex)) {
  app.use(
    "/warehouse/assets",
    express.static(path.join(warehouseDistPath, "assets"), {
      maxAge: "1y",
      immutable: true,
      index: false,
    })
  );
}

if (distIndex && fs.existsSync(distIndex)) {
  logger.info(`[SERVE] Client dist: ${distPath}`);
  app.use(
    express.static(distPath, {
      maxAge: "1y",
      immutable: true,
      setHeaders(res, filePath) {
        if (filePath.endsWith(".html") || filePath.endsWith("theme-init.js")) {
          res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
        }
      },
    })
  );
} else {
  logger.warn(
    CLIENT_APP_URL
      ? `[SERVE] Client dist NOT found - requests will redirect to ${CLIENT_APP_URL}`
      : "[SERVE] Client dist NOT found - client app will not be served"
  );
}

app.get(["/", "/index.html"], (req, res) => {
  if (distIndex && fs.existsSync(distIndex)) {
    sendSpaIndex(res, distIndex);
    return;
  }
  if (CLIENT_APP_URL) {
    res.redirect(302, CLIENT_APP_URL);
    return;
  }
  res.status(200).json({ success: true, message: "KMJ ERP API" });
});

app.get(["/warehouse", "/warehouse/"], (req, res) => {
  if (warehouseIndex && fs.existsSync(warehouseIndex)) {
    sendSpaIndex(res, warehouseIndex);
    return;
  }
  if (WAREHOUSE_APP_URL) {
    res.redirect(302, WAREHOUSE_APP_URL);
    return;
  }
  res.status(404).end();
});

app.get(["/warehouse/*"], (req, res) => {
  if (warehouseIndex && fs.existsSync(warehouseIndex)) {
    if (isAssetRequest(req.path)) {
      res.status(404).end();
      return;
    }
    sendSpaIndex(res, warehouseIndex);
    return;
  }
  if (!isAssetRequest(req.path) && WAREHOUSE_APP_URL) {
    res.redirect(302, WAREHOUSE_APP_URL);
    return;
  }
  res.status(404).end();
});

app.get("*", (req, res) => {
  const decision = resolveSpaRoute({
    path: req.path,
    hasClientBuild: Boolean(distIndex) && fs.existsSync(distIndex),
    hasWarehouseBuild: Boolean(warehouseIndex) && fs.existsSync(warehouseIndex),
    clientUrl: CLIENT_APP_URL,
    warehouseUrl: WAREHOUSE_APP_URL,
  });

  switch (decision.kind) {
    case "api-404":
      res.status(404).json({ success: false, message: "API route not found" });
      return;
    case "serve-client":
      sendSpaIndex(res, distIndex);
      return;
    case "serve-warehouse":
      sendSpaIndex(res, warehouseIndex);
      return;
    case "redirect":
      res.redirect(302, decision.location);
      return;
    case "asset-404":
      res.status(404).end();
      return;
    default:
      res.status(200).json({ success: true, message: "KMJ ERP API" });
  }
});

app.use(errorHandler);

export default app;
