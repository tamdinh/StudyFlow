export { parseDecimal } from "@studyflow/question-schema";

export const formatDecimal = (value: number | null) =>
  value === null
    ? ""
    : value.toLocaleString("vi-VN", { maximumFractionDigits: 10, useGrouping: false });
