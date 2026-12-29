export function orderNumber(id: string): string {
  return `ORD-${id.replace(/-/g, "").slice(-8).toUpperCase()}`;
}
