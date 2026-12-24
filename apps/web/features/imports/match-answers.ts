import type { SheetRow } from "@/services/imports/answers";

/** A number as a list of answers or a document writes it: "Câu 5.", "(5)" and "5" are the same. */
const plainNumber = (number: string) =>
  number
    .toLowerCase()
    .replace(/^\D+/, "")
    .replace(/[\s.:)\]]+/g, "");

/**
 * Which line of the sheet each answer of a list belongs to, by the number of its question. A number
 * that the exam uses twice, as in exams whose parts start at 1 again, belongs to none for certain.
 */
export function matchByNumber<T extends { number: string }>(
  rows: SheetRow[],
  answers: T[],
): { byKey: Map<string, T>; unmatched: string[] } {
  const rowsByNumber = new Map<string, SheetRow[]>();
  for (const row of rows) {
    // Questions of a passage have no numbers of their own.
    if (row.part !== null) continue;
    const number = plainNumber(row.number ?? row.label);
    rowsByNumber.set(number, [...(rowsByNumber.get(number) ?? []), row]);
  }
  const byKey = new Map<string, T>();
  const unmatched: string[] = [];
  for (const answer of answers) {
    const found = rowsByNumber.get(plainNumber(answer.number));
    if (found?.length === 1) byKey.set(found[0]!.key, answer);
    else unmatched.push(answer.number);
  }
  return { byKey, unmatched };
}
