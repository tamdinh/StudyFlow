import {
  emptyBody,
  findProblems,
  newPartId,
  questionBodySchema,
  richTextFromPlain,
  simpleQuestionTypes,
  tidyBody,
  type InlineNode,
  type ProblemCode,
  type QuestionBody,
  type QuestionPart,
  type RichText,
  type SimpleQuestionType,
} from "@studyflow/question-schema";
import Papa from "papaparse";
import { parseDecimal } from "@/lib/decimal";
import { getMessages, type Messages } from "@/lib/i18n";
import {
  difficulties,
  MAX_ROWS,
  questionDetailsSchema,
  type Difficulty,
} from "@/lib/question-schemas";

export const optionColumns = ["A", "B", "C", "D", "E", "F"] as const;

type ErrorCode = keyof Messages["importQuestions"]["errors"];
export type RowError = { row?: number; error?: ErrorCode; problem?: ProblemCode };
export type ImportedQuestion = {
  body: QuestionBody;
  difficulty: Difficulty;
  score: number;
  tags: string[];
};
export type ImportResult = { questions: ImportedQuestion[]; errors: RowError[] };

type Row = Record<string, string>;
class CellError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode) {
    super(code);
    this.code = code;
  }
}

const same = (text: string) =>
  text
    .normalize("NFC")
    .toLowerCase()
    .replace(/[\s/]+/g, "");
const splitList = (text: string, separator: string | RegExp) =>
  text
    .split(separator)
    .map((item) => item.trim())
    .filter(Boolean);

/**
 * Turns `$...$` into formulas and, for fill-in-the-blank questions, `___` into gaps. As in Pandoc,
 * a dollar sign next to a space or before a digit is money: "$5 and $10" has no formula.
 */
function toRichText(text: string, blankIds?: string[]): RichText {
  const pattern = /\$(?=\S)([^$\n]*[^$\s])\$(?!\d)|_{3,}/g;
  const doc = richTextFromPlain(text);
  for (const block of doc.content) {
    if (block.type !== "paragraph" || !block.content) continue;
    block.content = block.content.flatMap((node): InlineNode[] => {
      if (node.type !== "text") return [node];
      const nodes: InlineNode[] = [];
      let end = 0;
      const addText = (part: string) => part && nodes.push({ type: "text", text: part });
      for (const match of node.text.matchAll(pattern)) {
        const latex = match[1];
        if (latex === undefined && !blankIds) continue;
        addText(node.text.slice(end, match.index));
        end = match.index + match[0].length;
        if (latex !== undefined) nodes.push({ type: "inlineMath", attrs: { latex } });
        else {
          const id = newPartId();
          blankIds?.push(id);
          nodes.push({ type: "blank", attrs: { id } });
        }
      }
      addText(node.text.slice(end));
      return nodes;
    });
  }
  return doc;
}

const toPart = (text: string): QuestionPart => ({ id: newPartId(), content: toRichText(text) });

/** The options that "A, C" or "ac" names. */
function namedOptions(answer: string, options: Map<string, QuestionPart>): string[] {
  const letters = answer.toUpperCase().match(/[A-Z]/g) ?? [];
  if (letters.join("") !== answer.toUpperCase().replace(/[\s,;.]+/g, "")) {
    throw new CellError("answer");
  }
  return letters.map((letter) => {
    const option = options.get(letter);
    if (!option) throw new CellError("answer");
    return option.id;
  });
}

function toBody(type: SimpleQuestionType, row: Row): unknown {
  const { questions } = getMessages();
  const answer = row.answer ?? "";
  const { content: emptyContent, answerKey } = emptyBody(type);
  const blankIds: string[] = [];
  const content = {
    ...emptyContent,
    prompt: toRichText(row.prompt ?? "", type === "fill_blank" ? blankIds : undefined),
  };
  const key = { ...answerKey, explanation: toRichText(row.explanation ?? "") };
  const cells = optionColumns.flatMap((letter) => {
    const text = row[letter];
    return text ? [{ letter, text }] : [];
  });

  switch (type) {
    case "single_choice":
    case "multiple_choice": {
      const options = new Map(cells.map(({ letter, text }) => [letter as string, toPart(text)]));
      const correct = namedOptions(answer, options);
      if (type === "single_choice" && correct.length > 1) throw new CellError("answer");
      return {
        content: { ...content, options: [...options.values()] },
        answerKey: { ...key, correctOptionId: correct[0] ?? null, correctOptionIds: correct },
      };
    }
    case "true_false": {
      const isTrue = same(answer) === same(questions.true);
      if (answer && !isTrue && same(answer) !== same(questions.false)) {
        throw new CellError("answer");
      }
      return { content, answerKey: { ...key, correct: answer ? isTrue : null } };
    }
    case "fill_blank": {
      const answers = answer.split(";");
      if (answer && answers.length !== blankIds.length) throw new CellError("answer");
      const blanks = blankIds.map((id, index) => ({
        id,
        accepted: splitList(answers[index] ?? "", "|"),
      }));
      return { content, answerKey: { ...key, blanks } };
    }
    case "numeric": {
      const [value = "", tolerance = "0", ...rest] = answer.split(/±|\+\/-/);
      const parsed = parseDecimal(value);
      const distance = parseDecimal(tolerance);
      if (answer && (parsed === null || distance === null || distance < 0 || rest.length > 0)) {
        throw new CellError("answer");
      }
      return { content, answerKey: { ...key, value: parsed, tolerance: distance ?? 0 } };
    }
    case "matching": {
      const pairs = cells.map(({ text }) => {
        const sides = splitList(text, /->|→/);
        if (sides.length !== 2) throw new CellError("pair");
        return { left: toPart(sides[0]!), right: toPart(sides[1]!) };
      });
      return {
        content: {
          ...content,
          left: pairs.map(({ left }) => left),
          right: pairs.map(({ right }) => right),
        },
        answerKey: {
          ...key,
          pairs: pairs.map(({ left, right }) => ({ leftId: left.id, rightId: right.id })),
        },
      };
    }
    case "ordering": {
      const items = cells.map(({ text }) => toPart(text));
      return {
        content: { ...content, items },
        answerKey: { ...key, order: items.map((i) => i.id) },
      };
    }
    case "short_answer":
    case "essay":
      return { content, answerKey: { ...key, sampleAnswer: toRichText(answer) } };
  }
}

function toQuestion(row: Row): ImportedQuestion {
  const { questions } = getMessages();
  const type = simpleQuestionTypes.find((name) => same(questions.types[name]) === same(row.type!));
  if (!type) throw new CellError("type");
  const difficulty = row.difficulty
    ? difficulties.find((name) => same(questions.difficulties[name]) === same(row.difficulty!))
    : "medium";
  if (!difficulty) throw new CellError("difficulty");
  const { shape } = questionDetailsSchema;
  const score = shape.score.safeParse(row.score ? parseDecimal(row.score) : 1);
  if (!score.success) throw new CellError("score");
  const tags = shape.tags.safeParse(splitList(row.tags ?? "", ","));
  const body = questionBodySchema.safeParse(tidyBody(toBody(type, row) as QuestionBody));
  if (!body.success || !tags.success) throw new CellError("invalid");
  return { body: body.data, difficulty, score: score.data, tags: tags.data };
}

/** Reads cells copied from a spreadsheet, or a CSV file. The first row names the columns. */
export function readTable(text: string): ImportResult {
  const { columns } = getMessages().importQuestions;
  const names = new Map<string, string>([
    ...Object.entries(columns).map(([key, label]) => [same(label), key] as const),
    ...optionColumns.map((letter) => [same(letter), letter] as const),
  ]);
  const { data } = Papa.parse<string[]>(text.replace(/^\uFEFF/, ""), {
    delimitersToGuess: ["\t", ",", ";"],
  });
  const header = (data[0] ?? []).map((cell) => names.get(same(cell)));
  if (!header.includes("type") || !header.includes("prompt")) {
    return { questions: [], errors: [{ error: "header" }] };
  }
  const rows = data
    .slice(1)
    // Numbered as in the spreadsheet, where the header is row 1.
    .map((cells, index) => ({ number: index + 2, cells: cells.map((cell) => cell.trim()) }))
    .filter(({ cells }) => cells.some(Boolean));
  if (rows.length > MAX_ROWS) return { questions: [], errors: [{ error: "tooMany" }] };

  const result: ImportResult = { questions: [], errors: [] };
  for (const { number, cells } of rows) {
    const row: Row = { type: "" };
    header.forEach((name, index) => {
      if (name) row[name] = cells[index] ?? "";
    });
    try {
      const question = toQuestion(row);
      const problems = findProblems(question.body);
      if (problems.length === 0) result.questions.push(question);
      result.errors.push(...problems.map(({ code }) => ({ row: number, problem: code })));
    } catch (error) {
      if (!(error instanceof CellError)) throw error;
      result.errors.push({ row: number, error: error.code });
    }
  }
  return result;
}

/** One example of each type, as a CSV file that Excel opens with the right letters. */
export function templateCsv(): string {
  const { importQuestions, questions } = getMessages();
  const { columns } = importQuestions;
  const { types, difficulties: levels } = questions;
  const fields = [
    "type",
    "prompt",
    ...optionColumns,
    "answer",
    "explanation",
    "difficulty",
  ] as const;
  const examples: Partial<Record<(typeof fields)[number] | "score" | "tags", string>>[] = [
    {
      type: types.single_choice,
      prompt: "$\\frac{1}{2} + \\frac{1}{4}$ bằng bao nhiêu?",
      A: "$\\frac{2}{6}$",
      B: "$\\frac{3}{4}$",
      C: "$\\frac{1}{6}$",
      answer: "B",
      explanation: "Quy đồng mẫu số: $\\frac{2}{4} + \\frac{1}{4}$.",
      difficulty: levels.easy,
      score: "1",
      tags: "phân số",
    },
    {
      type: types.multiple_choice,
      prompt: "Những số nào chia hết cho 3?",
      A: "9",
      B: "10",
      C: "12",
      answer: "A, C",
    },
    { type: types.true_false, prompt: "Mặt Trời mọc ở hướng Đông.", answer: questions.true },
    {
      type: types.fill_blank,
      prompt: "I ___ a student. She ___ a teacher.",
      answer: "am|'m; is|'s",
    },
    {
      type: types.numeric,
      prompt: "Tính chu vi hình tròn có đường kính 2 cm.",
      answer: "6,28 ± 0,01",
    },
    {
      type: types.matching,
      prompt: "Nối con vật với tiếng Anh.",
      A: "mèo -> cat",
      B: "chó -> dog",
      C: "chim -> bird",
    },
    { type: types.ordering, prompt: "Xếp từ bé đến lớn.", A: "0,5", B: "0,75", C: "1,2" },
    { type: types.short_answer, prompt: "Thủ đô của Việt Nam là gì?", answer: "Hà Nội" },
    { type: types.essay, prompt: "Tả một người bạn của em.", difficulty: levels.hard, score: "5" },
  ];
  const all = [...fields, "score", "tags"] as const;
  const label = (name: (typeof all)[number]) =>
    name in columns ? columns[name as keyof typeof columns] : name;
  const rows = [all.map(label), ...examples.map((row) => all.map((name) => row[name] ?? ""))];
  return `\uFEFF${Papa.unparse(rows)}`;
}
