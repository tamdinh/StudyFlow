/**
 * The question numbers that are skipped: 1, 2, 5 lacks 3 and 4. Numbers may start again in a new part
 * of an exam. Labels that are not plain numbers, such as "2a", say nothing.
 */
export function missingNumbers(labels: (string | null)[]): number[] {
  const numbers = labels.flatMap((label) => (/^\d{1,3}$/.test(label ?? "") ? [Number(label)] : []));
  const missing = numbers.flatMap((number, index) => {
    const previous = numbers[index - 1] ?? 0;
    const first = number > previous ? previous + 1 : 1;
    return Array.from({ length: number - first }, (_, step) => first + step);
  });
  // An exam that begins at 41 is a part of a longer one, not one that lacks 40 questions.
  const start = numbers[0] ?? 1;
  return missing.slice(start > 5 ? start - 1 : 0).filter((number) => !numbers.includes(number));
}
