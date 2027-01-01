import { AppError } from "../middleware/errorHandler";
export function withPd<T extends { pdRight?: unknown; pdLeft?: unknown; pd?: unknown }>(data: T) {
  if (!data.pdRight && !data.pdLeft) return data;
  const right = Number(data.pdRight),
    left = Number(data.pdLeft);
  if (!Number.isFinite(right + left) || right <= 0 || left <= 0)
    throw new AppError(400, "Enter positive right and left PD measurements");
  return {
    ...data,
    pdRight: String(right),
    pdLeft: String(left),
    pd: String(Math.round((right + left) * 100) / 100),
  };
}
