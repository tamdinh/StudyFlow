/**
 * Reads a whole list of answers that someone typed or pasted: "1A 2C 3B", "1. 12" on each line, a
 * row of numbers above a row of answers as copied from a table, or letters alone, "ACBDA".
 */
export type AnswerList =
  { numbered: { number: string; answer: string }[] } | { letters: string[] } | null;

/** A number that may begin an answer: "1.", "Câu 1:", "1)", "1 " or, before a letter, "1". */
const marker =
  /(?<![\p{L}\p{N}.,/])(?:(?:câu(?:\s+hỏi)?|bài|question)\s*)?(\d{1,3}(?:[a-d](?=\s*[.):=]))?)(\s*[.):=–-]\s*|\s+|(?=[a-h](?![\p{L}\p{N}])))/giu;
const startsWithLetter = /^[a-h](?![\p{L}\p{N}])|^[đs](?![\p{L}\p{N}])/iu;

function entriesOf(line: string): { number: string; answer: string }[] {
  const found: { number: string; start: number; end: number }[] = [];
  let isLetterList = false;
  for (const match of line.matchAll(marker)) {
    const number = match[1]!.toLowerCase();
    const end = match.index + match[0].length;
    const previous = found.at(-1);
    if (!previous) {
      // Anything else before it makes the line a heading or a sentence.
      if (match.index > 0) return [];
      isLetterList = startsWithLetter.test(line.slice(end));
    } else {
      // Another answer in the same line counts on, or is one more letter of a list of letters.
      const countsOn = Number.parseInt(number) === Number.parseInt(previous.number) + 1;
      const isMarked = /[.):=]/.test(match[2]!);
      const isLetter = isLetterList && startsWithLetter.test(line.slice(end));
      if (!(countsOn && isMarked) && !isLetter) continue;
    }
    found.push({ number, start: match.index, end });
  }
  return found.flatMap(({ number, end }, index) => {
    const answer = line
      .slice(end, found[index + 1]?.start)
      .replace(/[\s,;|]+$/, "")
      .trim();
    return answer ? [{ number, answer }] : [];
  });
}

const cellsOf = (line: string) =>
  line
    .split(line.includes("\t") || line.includes("|") ? /[\t|]/ : /\s+/)
    .map((cell) => cell.trim())
    .filter(Boolean);
const label = /^(câu(\s+hỏi)?|đáp\s+án|question|answers?|key)$/i;
const isNumber = (cell: string) => /^\d{1,3}[a-d]?\.?$/i.test(cell);

/** A row of numbers and, below it, their answers. Null when the two lines are not that. */
function pairedRows(upper: string, lower: string): { number: string; answer: string }[] | null {
  const numbers = cellsOf(upper).filter((cell) => !label.test(cell));
  const answers = cellsOf(lower).filter((cell) => !label.test(cell));
  const isTable =
    numbers.length >= 2 &&
    numbers.length === answers.length &&
    numbers.every(isNumber) &&
    !answers.every(isNumber);
  // A table of numeric answers says which row is which: the numbers count on.
  const countsOn = numbers.every(
    (cell, at) => at === 0 || Number.parseInt(cell) === Number.parseInt(numbers[at - 1]!) + 1,
  );
  const isNumeric =
    numbers.length >= 3 && numbers.length === answers.length && numbers.every(isNumber) && countsOn;
  if (!isTable && !isNumeric) return null;
  return numbers.map((cell, at) => ({
    number: cell.replace(/\.$/, "").toLowerCase(),
    answer: answers[at]!,
  }));
}

export function parseAnswerText(text: string): AnswerList {
  const lines = text
    .normalize("NFC")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const together = lines.join("").replace(/[\s,;.|/-]+/g, "");
  if (/^[a-hđs]+$/i.test(together)) return { letters: [...together.toUpperCase()] };
  const numbered: { number: string; answer: string }[] = [];
  for (let index = 0; index < lines.length; index++) {
    const pairs = index + 1 < lines.length ? pairedRows(lines[index]!, lines[index + 1]!) : null;
    if (pairs) index++;
    for (const entry of pairs ?? entriesOf(lines[index]!)) {
      if (!numbered.some(({ number }) => number === entry.number)) numbered.push(entry);
    }
  }
  return numbered.length > 0 ? { numbered } : null;
}
