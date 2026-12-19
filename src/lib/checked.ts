/**
 * Small runtime checks for values that arrive from the network, the database or the DOM,
 * where the declared type cannot be trusted. Safe to import from browser and server code.
 */

/** True for a plain object value (not null, not an array). */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The value as an object, or an empty object when it is anything else. */
export function recordOf(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

/** The value as a list, or an empty list when it is anything else. */
export function listOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** The value as a list of objects; entries that are not objects are dropped. */
export function recordsOf(value: unknown): Record<string, unknown>[] {
  return listOf(value).filter(isRecord);
}

export function isString(value: unknown): value is string {
  return typeof value === "string";
}

/** Keeps non-empty strings, for lists built with optional ids. */
export function isFilledString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

/** The value when it is a string, otherwise null. */
export function textOrNull(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

/** The value when it is a string, otherwise the fallback. */
export function textOr(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

/** The value when it is a finite number, otherwise null. */
export function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Database decimals can arrive as text, so amounts are always coerced before maths. */
export function toNumber(value: unknown): number {
  return Number(value);
}

/** Text form of a scalar; objects become an empty string instead of "[object Object]". */
export function toText(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return String(value);
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return String(value);
  }
  if (value instanceof Date) return value.toString();
  return "";
}

/** True when the value is one of the allowed options. */
export function isOneOf<T extends string>(options: readonly T[], value: unknown): value is T {
  return typeof value === "string" && options.some((option) => option === value);
}

/** The option matching the value, or the fallback when it is not an allowed option. */
export function oneOf<T extends string>(options: readonly T[], value: unknown, fallback: T): T {
  return isOneOf(options, value) ? value : fallback;
}

/** Message of a thrown value. */
export function errorMessage(error: unknown, fallback = "Something went wrong"): string {
  if (error instanceof Error) return error.message;
  if (isRecord(error) && typeof error["message"] === "string") return error["message"];
  return fallback;
}

/** Sort order for plain text that matches the default array ordering. */
export function byText(a: string, b: string): number {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

/** A joined row can arrive as one object or as a list; this returns the single row. */
export function firstOf<T>(value: T | T[] | null | undefined): T | undefined {
  if (Array.isArray(value)) return value[0];
  return value ?? undefined;
}

/** Name of a thrown value, such as "AbortError". */
export function errorName(error: unknown): string {
  return isRecord(error) || error instanceof Error ? toText(Reflect.get(error, "name")) : "";
}
