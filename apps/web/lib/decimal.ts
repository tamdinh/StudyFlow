/** Reads a number as people here type it, "3,5", or with a point. Null for anything else. */
export function parseDecimal(text: string): number | null {
  const trimmed = text.trim().replace(/^[−–]/, "-");
  if (!/^[+-]?\d{1,15}([.,]\d{1,10})?$/.test(trimmed)) return null;
  return Number(trimmed.replace(",", "."));
}

export const formatDecimal = (value: number | null) =>
  value === null
    ? ""
    : value.toLocaleString("vi-VN", { maximumFractionDigits: 10, useGrouping: false });
