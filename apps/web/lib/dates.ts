/** Everyone here lives by one clock, and it has no daylight saving time. */
const timeZone = "Asia/Ho_Chi_Minh";
const offset = "+07:00";

const dateTime = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone,
});
export const formatDateTime = (date: Date) => dateTime.format(date);

const day = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone,
});
export const formatDate = (date: Date) => day.format(date);

/** The value of an `<input type="datetime-local">`: "2026-01-31T07:30". */
export function toLocalInput(date: Date | null): string {
  if (!date) return "";
  return new Date(date.getTime() + 7 * 3_600_000).toISOString().slice(0, 16);
}

/** Null for an empty field, and for a date that does not exist. */
export function fromLocalInput(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)) return null;
  const date = new Date(`${value}${offset}`);
  return Number.isNaN(date.getTime()) ? null : date;
}
