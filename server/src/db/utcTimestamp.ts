import { Prisma } from "./prisma";

// Prisma stores DateTime as a UTC timestamp without time zone, but binds a raw
// Date parameter as timestamptz. Convert the parameter, keeping the column indexable.
export function utcTimestamp(value: Date) {
  return Prisma.sql`(${value}::timestamptz AT TIME ZONE 'UTC')`;
}
