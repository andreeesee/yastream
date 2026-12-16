/**
 * Safe date helpers.
 *
 * Provider APIs (KissKH, OneTouchTV, MKVDrama, iDrama) sometimes return empty,
 * malformed, or year-only dates. `new Date(bad).toISOString()` throws
 * `RangeError: Invalid time value`, which crashed the whole meta handler.
 */

function isValidDate(d: Date): boolean {
  return d instanceof Date && !Number.isNaN(d.getTime());
}

/** Parse a provider date value (string, number year, Date) into a valid Date or null. */
export function parseDateSafe(value: unknown): Date | null {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) return isValidDate(value) ? value : null;
  if (typeof value === "number") {
    // Treat 4-digit numbers as a year, anything else as epoch ms
    const d =
      value >= 1000 && value <= 9999
        ? new Date(Date.UTC(value, 0, 1))
        : new Date(value);
    return isValidDate(d) ? d : null;
  }
  const str = String(value).trim();
  if (!str) return null;
  if (/^\d{4}$/.test(str)) {
    const d = new Date(Date.UTC(parseInt(str, 10), 0, 1));
    return isValidDate(d) ? d : null;
  }
  const d = new Date(str);
  return isValidDate(d) ? d : null;
}

/** ISO string for a provider date, falling back to `fallback` (default: now). */
export function safeIsoDate(value: unknown, fallback: Date = new Date()): string {
  return (parseDateSafe(value) ?? fallback).toISOString();
}

/** Year for a provider date, falling back to `fallbackYear` (default: current year). */
export function safeYear(
  value: unknown,
  fallbackYear: number = new Date().getFullYear(),
): number {
  return parseDateSafe(value)?.getUTCFullYear() ?? fallbackYear;
}

/** ISO date for Jan 1 of a given year, or fallback if year is invalid. */
export function isoFromYear(
  year: unknown,
  fallback: Date = new Date(),
): string {
  const y = typeof year === "string" ? parseInt(year, 10) : (year as number);
  if (typeof y === "number" && Number.isInteger(y) && y >= 1000 && y <= 9999) {
    return new Date(Date.UTC(y, 0, 1)).toISOString();
  }
  return fallback.toISOString();
}
