import { expect, it } from "vitest";
import example from "./extracted.example.json" with { type: "json" };
import exam from "./extracted-exam.example.json" with { type: "json" };
import {
  bodyFromExtracted,
  extractedExamSchema,
  extractedQuestionSchema,
  type ExtractedQuestion,
} from "./extracted.ts";
import { richTextFromImport } from "./from-text.ts";
import { findProblems } from "./problems.ts";
import { plainText } from "./text.ts";

const base: ExtractedQuestion = {
  number: "1",
  type: "short_answer",
  prompt: "Hỏi?",
  options: [],
  left: [],
  right: [],
  unit: "",
  answers: [],
  explanation: null,
  score: null,
  questions: [],
};
const read = (changes: Partial<ExtractedQuestion>) =>
  bodyFromExtracted({ ...base, ...changes }).body;
const problems = (changes: Partial<ExtractedQuestion>) =>
  findProblems(read(changes)).map(({ code }) => code);

it("reads what the worker writes", () => {
  const questions = example.map((question) => extractedQuestionSchema.strict().parse(question));
  expect(questions).toEqual(example);
  expect(extractedExamSchema.strict().parse(exam)).toEqual(exam);
  const read = questions.map(bodyFromExtracted);
  expect(read.map(({ body }) => findProblems(body))).toEqual([[], [], []]);
  expect(read.map(({ score }) => score)).toEqual([0.5, 1, 1]);

  const [choice, matching, passage] = read.map(({ body }) => body);
  if (choice?.content.type !== "single_choice" || choice.answerKey.type !== "single_choice") {
    throw new Error("wrong type");
  }
  expect(choice.answerKey.correctOptionId).toBe(choice.content.options[0]?.id);

  if (matching?.content.type !== "matching" || matching.answerKey.type !== "matching") {
    throw new Error("wrong type");
  }
  const { left, right } = matching.content;
  const textOf = (parts: typeof left, id: string) =>
    plainText(parts.find((part) => part.id === id)!.content);
  expect(
    matching.answerKey.pairs.map((pair) => [
      textOf(left, pair.leftId),
      textOf(right, pair.rightId),
    ]),
  ).toEqual([
    ["mèo", "cat"],
    ["chó", "dog"],
  ]);

  expect(passage?.content).toMatchObject({ type: "reading", questions: [{ score: 2 }, {}] });
  expect(passage?.answerKey).toMatchObject({
    answers: [{ key: { blanks: [{ accepted: ["cat", "kitten"] }] } }, { key: { correct: false } }],
  });
});

it("leaves an answer out rather than guess what it means", () => {
  const options = ["một", "hai"];
  for (const answers of [[], ["C"], ["A", "A"], ["?"], [""]]) {
    expect(problems({ type: "multiple_choice", options, answers })).toEqual(["noCorrectAnswer"]);
  }
  expect(problems({ type: "true_false", answers: ["có"] })).toEqual(["noCorrectAnswer"]);
  expect(problems({ type: "numeric", answers: ["1/2"] })).toEqual(["noCorrectAnswer"]);
  expect(problems({ type: "ordering", options, answers: ["A"] })).toEqual(["noCorrectAnswer"]);
  const matching = { left: options, right: ["x", "y"] };
  expect(problems({ ...matching, type: "matching", answers: ["1", "1"] })).toEqual([
    "noCorrectAnswer",
  ]);
  expect(problems({ ...matching, type: "matching", answers: ["1", "3"] })).toEqual([
    "noCorrectAnswer",
  ]);
  expect(problems({ type: "fill_blank", prompt: "a ___ b ___", answers: ["x"] })).toEqual([
    "blankWithoutAnswer",
  ]);
});

it("takes several right answers as a question with several choices", () => {
  const body = read({ type: "single_choice", options: ["một", "hai", "ba"], answers: ["A", "C"] });
  expect(body.content.type).toBe("multiple_choice");
  expect(findProblems(body)).toEqual([]);
});

it("keeps the text of a question that cannot be stored as it is", () => {
  const body = read({ type: "essay", prompt: `$${"x".repeat(3000)}$` });
  expect(plainText(body.content.prompt)).toContain("xxx");
});

it("shows a picture as large and where the document has it", () => {
  const id = "0b8e3f7e-3f0a-4a55-9a52-0e5bb3a6f1d2";
  const body = read({
    type: "short_answer",
    prompt: `Xem hình.\n![](${id})`,
    layouts: { [id]: { width: 74, align: "center" } },
  });
  expect(body.content.prompt.content[1]).toEqual({
    type: "image",
    attrs: { assetId: id, alt: "", width: 74, align: "center" },
  });
});

it("shows a table and the text in its cells where the document has them", () => {
  const [table] = richTextFromImport(
    "| :---: |\n| a | b | c |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n| :---: | --- | ---: |",
  ).content;
  if (table?.type !== "table") throw new Error("not a table");
  expect(table.attrs).toEqual({ align: "center" });
  expect(table.content.map((row) => row.content.map((cell) => cell.type))).toEqual([
    ["tableHeader", "tableHeader", "tableHeader"],
    ["tableCell", "tableCell", "tableCell"],
  ]);
  for (const row of table.content) {
    expect(row.content.map(({ content }) => (content[0] as { attrs?: unknown }).attrs)).toEqual([
      { align: "center" },
      undefined,
      { align: "right" },
    ]);
  }
});

it("reads the notation of imported documents", () => {
  const id = "0b8e3f7e-3f0a-4a55-9a52-0e5bb3a6f1d2";
  const doc = richTextFromImport(
    `Đo <b>c<u>a</u></b>t, cm<sup>2</sup> và $a<b$\n$$x^2$$\nhình ![](${id}) bên\n| a \\| b | c |\n| --- | --- |\n| 1 |\n<script>`,
  );
  const text = (value: string, ...marks: string[]) => ({
    type: "text",
    text: value,
    ...(marks.length > 0 && { marks: marks.map((type) => ({ type })) }),
  });
  const cell = (type: string, value?: string) => ({
    type,
    content: [{ type: "paragraph", ...(value && { content: [text(value)] }) }],
  });
  expect(doc.content).toEqual([
    {
      type: "paragraph",
      content: [
        text("Đo "),
        text("c", "bold"),
        text("a", "bold", "underline"),
        text("t, cm"),
        text("2", "superscript"),
        text(" và "),
        { type: "inlineMath", attrs: { latex: "a<b" } },
      ],
    },
    { type: "blockMath", attrs: { latex: "x^2" } },
    { type: "paragraph", content: [text("hình")] },
    { type: "image", attrs: { assetId: id, alt: "" } },
    { type: "paragraph", content: [text("bên")] },
    {
      type: "table",
      content: [
        { type: "tableRow", content: [cell("tableHeader", "a | b"), cell("tableHeader", "c")] },
        { type: "tableRow", content: [cell("tableCell", "1"), cell("tableCell")] },
      ],
    },
    { type: "paragraph", content: [text("<script>")] },
  ]);
});
