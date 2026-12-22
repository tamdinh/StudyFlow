import { blankIds, plainText, type QuestionBody } from "@studyflow/question-schema";
import { describe, expect, it } from "vitest";
import { MAX_ROWS } from "@/lib/question-schemas";
import { readTable, templateCsv } from "./import-table";

const header = "Loại\tCâu hỏi\tA\tB\tC\tĐáp án\tĐiểm\tĐộ khó\tNhãn";
const read = (...rows: string[]) => readTable([header, ...rows].join("\n"));
const only = (row: string) => {
  const { questions, errors } = read(row);
  expect(errors).toEqual([]);
  return questions[0]!;
};
const correctText = ({ content, answerKey }: QuestionBody) => {
  if (content.type !== "single_choice" || answerKey.type !== "single_choice") return null;
  const option = content.options.find(({ id }) => id === answerKey.correctOptionId);
  return option && plainText(option.content);
};

describe("readTable", () => {
  it("reads its own template, with every type", () => {
    const { questions, errors } = readTable(templateCsv());
    expect(errors).toEqual([]);
    expect(questions.map(({ body }) => body.content.type)).toEqual([
      "single_choice",
      "multiple_choice",
      "true_false",
      "fill_blank",
      "numeric",
      "matching",
      "ordering",
      "short_answer",
      "essay",
    ]);
    expect(correctText(questions[0]!.body)).toBe("\\frac{3}{4}");
    expect(questions[0]).toMatchObject({ difficulty: "easy", tags: ["phân số"] });
    expect(questions[4]!.body.answerKey).toMatchObject({ value: 6.28, tolerance: 0.01 });
  });

  it("reads cells with line breaks and quotes, as spreadsheets copy them", () => {
    const { body, score, difficulty } = only(
      'một lựa chọn\t"Dòng 1\nDòng ""2"""\tx\ty\t\tb\t2,5\tKHÓ\t',
    );
    expect(body.content.prompt.content).toHaveLength(2);
    expect(plainText(body.content.prompt)).toBe('Dòng 1 Dòng "2"');
    expect(correctText(body)).toBe("y");
    expect({ score, difficulty }).toEqual({ score: 2.5, difficulty: "hard" });
  });

  it("gives each blank its own answers", () => {
    const { body } = only("Điền vào chỗ trống\tI ___ and she ____.\t\t\t\tam | 'm ; is");
    const [first, second] = blankIds(body.content.prompt);
    expect(body.answerKey).toMatchObject({
      blanks: [
        { id: first, accepted: ["am", "'m"] },
        { id: second, accepted: ["is"] },
      ],
    });
  });

  it("tells formulas from money", () => {
    const types = (prompt: string) => {
      const [block] = only(`Tự luận\t${prompt}`).body.content.prompt.content;
      return block?.type === "paragraph" ? block.content?.map(({ type }) => type) : null;
    };
    expect(types("Tính $x^2$ nhé")).toEqual(["text", "inlineMath", "text"]);
    expect(types("It costs $5 and $10.")).toEqual(["text"]);
  });

  it("keeps the right order of an ordering question only in its key", () => {
    const { content, answerKey } = only("Sắp xếp thứ tự\tXếp\t1\t2\t3").body;
    if (content.type !== "ordering" || answerKey.type !== "ordering") throw new Error("wrong type");
    const texts = answerKey.order.map((id) => content.items.find((item) => item.id === id)!);
    expect(texts.map((item) => plainText(item.content))).toEqual(["1", "2", "3"]);
  });

  it.each([
    ["Trắc nghiệm\tx", { error: "type" }],
    ["Một lựa chọn\tx\ta\tb\t\tC", { error: "answer" }],
    ["Một lựa chọn\tx\ta\tb\t\tA, B", { error: "answer" }],
    ["Một lựa chọn\tx\ta\tb\t\t1", { error: "answer" }],
    ["Một lựa chọn\tx\ta\tb\t\t", { problem: "noCorrectAnswer" }],
    ["Đúng / Sai\tx\t\t\t\tcó", { error: "answer" }],
    ["Điền vào chỗ trống\t___ và ___\t\t\t\tmột", { error: "answer" }],
    ["Đáp án là số\tx\t\t\t\tba", { error: "answer" }],
    ["Ghép cặp\tx\ta - b\tc -> d", { error: "pair" }],
    ["Tự luận\tx\t\t\t\t\t0", { error: "score" }],
    ["Tự luận\tx\t\t\t\t\t1\tkhá", { error: "difficulty" }],
    ["Tự luận\t", { problem: "promptEmpty" }],
  ])("points at the row that is wrong: %j", (row, expected) => {
    const { questions, errors } = read("Tự luận\tđược", "", row);
    expect(questions).toHaveLength(1);
    expect(errors).toEqual([{ row: 4, ...expected }]);
  });

  it("needs a header and a reasonable number of rows", () => {
    expect(readTable("a\tb\nc\td").errors).toEqual([{ error: "header" }]);
    const many = Array.from({ length: MAX_ROWS + 1 }, () => "Tự luận\tx");
    expect(read(...many).errors).toEqual([{ error: "tooMany" }]);
  });
});
