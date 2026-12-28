import { createSecretKey } from "node:crypto";
import jwt from "jsonwebtoken";
import { JWT_SECRET, JWT_ACCESS_EXPIRY, JWT_REFRESH_EXPIRY, NODE_ENV } from "../config";

const SECRET = JWT_SECRET || (NODE_ENV === "production" ? "" : "dev-secret-not-for-production");
const verificationKey = SECRET ? createSecretKey(Buffer.from(SECRET)) : SECRET;

export function signAccess(payload: object) {
  return jwt.sign({ ...payload, tokenUse: "access" }, SECRET, {
    expiresIn: JWT_ACCESS_EXPIRY as jwt.SignOptions["expiresIn"],
  });
}

export function signRefresh(payload: object) {
  return jwt.sign({ ...payload, tokenUse: "refresh" }, SECRET, {
    expiresIn: JWT_REFRESH_EXPIRY as jwt.SignOptions["expiresIn"],
  });
}

export function verifyToken<T = Record<string, unknown>>(
  token: string,
  expected: "access" | "refresh" = "access"
): T {
  const payload = jwt.verify(token, verificationKey, { algorithms: ["HS256"] });
  if (typeof payload === "string" || !payload.sub || !payload.exp) throw new Error("Invalid token");
  // Older refresh tokens contained only sub and timestamps.
  const use =
    payload.tokenUse ?? ("username" in payload || "role" in payload ? "access" : "refresh");
  if (use !== expected) throw new Error("Wrong token type");
  return payload as T;
}
