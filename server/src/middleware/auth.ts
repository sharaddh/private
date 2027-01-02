import { Response, NextFunction } from "express";
import { getUserBranchAccess } from "../services/branchContext";
import { verifyToken } from "../utils/jwt";
import type { JwtPayload, AuthRequest } from "../types";

export { JwtPayload, AuthRequest } from "../types";

export function authenticate(req: AuthRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    res.status(401).json({ success: false, message: "Unauthorized" });
    return;
  }
  const token = header.split(" ")[1];
  try {
    const payload = verifyToken<JwtPayload>(token);
    req.user = payload;
    next();
  } catch {
    res.status(401).json({ success: false, message: "Invalid token" });
  }
}

export function optionalAuth(req: AuthRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (header && header.startsWith("Bearer ")) {
    try {
      const payload = verifyToken<JwtPayload>(header.split(" ")[1]);
      req.user = payload;
    } catch {
      req.user = undefined;
    }
  }
  next();
}

export function requireRole(...roles: string[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user || !roles.includes(req.user.role || "")) {
      res.status(403).json({ success: false, message: "Forbidden" });
      return;
    }
    next();
  };
}

// A still-valid access token must not outlive a removed account. Reuse the
// permission lookup in branchScope for the rest of this request.
export async function verifyActiveAccount(req: AuthRequest, res: Response, next: NextFunction) {
  if (
    !req.user ||
    ["/auth/login", "/auth/staff-login", "/auth/warehouse-login", "/auth/refresh"].includes(
      req.path
    )
  ) {
    next();
    return;
  }
  try {
    const access = await getUserBranchAccess(req.user.sub);
    if (!access || access.role !== req.user.role) {
      res.status(401).json({ success: false, message: "Session ended. Sign in again." });
      return;
    }
    res.locals.branchAccess = access;
    next();
  } catch (error) {
    next(error);
  }
}
