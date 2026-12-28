// Neon uses a different hostname for transaction pooling. Prisma's migration
// lock is session-scoped, so use a direct connection only in the CLI child.
export function migrationUrl(env) {
  const value =
    env.DATABASE_URL_UNPOOLED?.trim() ||
    env.DIRECT_URL?.trim() ||
    env.DATABASE_URL?.trim();
  if (!value) return;

  let url;
  try {
    url = new URL(value);
  } catch {
    // Let Prisma report invalid connection strings without logging credentials.
    return value;
  }
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !/^ep-[a-z0-9-]+-pooler(?:\.[a-z0-9-]+)+\.neon\.tech$/i.test(url.hostname)
  ) {
    return value;
  }
  url.hostname = url.hostname.replace(/-pooler\./i, ".");
  url.searchParams.delete("pgbouncer");
  return url.href;
}
