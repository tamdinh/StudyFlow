import { describe, expect, it } from "vitest";
import { carryOver } from "./carry-over.ts";
import { bodyFromExtracted, type ExtractedQuestion } from "./extracted.ts";
import type { QuestionBody } from "./question.ts";

const read = (fields: Partial<ExtractedQuestion>): QuestionBody =>
  bodyFromExtracted({
    number: "1",
    type: "single_choice",
    prompt: "Số nào lớn nhất?",
    options: ["1", "2", "3"],
    left: [],
    right: [],
    unit: "",
    answers: [],
    explanation: null,
    score: null,
    questions: [],
    ...fields,
  }).body;

const chosen = ({ content, answerKey }: QuestionBody) =>
  content.type === "single_choice" && answerKey.type === "single_choice"
    ? content.options.findIndex(({ id }) => id === answerKey.correctOptionId)
    : undefined;

describe("carryOver", () => {
  it("keeps the answer at its place among the options", () => {
    const before = read({ answers: ["C"], explanation: "Vì 3 lớn nhất." });
    const after = carryOver(before, read({ options: ["1", "2", "33"] }));
    expect(chosen(after)).toBe(2);
    expect(after.answerKey.explanation).toEqual(before.answerKey.explanation);
  });

  it("keeps what the new reading states itself", () => {
    const fresh = read({ answers: ["B"] });
    expect(carryOver(read({ answers: ["C"] }), fresh)).toBe(fresh);
  });

  it("drops an answer when the options do not line up any more", () => {
    const fresh = read({ options: ["1", "2", "3", "4"] });
    expect(chosen(carryOver(read({ answers: ["C"] }), fresh))).toBe(-1);
  });

  it("keeps a picture that the new reading did not find", () => {
    const before = read({ prompt: "Xem hình.\n![](0b9d5b0e-6f0a-4f4e-9a57-1f0f4b8a7c11)" });
    const after = carryOver(before, read({ prompt: "Xem hình bên." }));
    expect(after.content.prompt.content.map(({ type }) => type)).toEqual(["paragraph", "image"]);
  });

  it("keeps the answers of the questions of a passage", () => {
    const part = { ...{ options: ["1", "2"], left: [], right: [] }, unit: "", explanation: null };
    const passage = (answers: string[]) =>
      read({
        type: "reading",
        prompt: "Đoạn văn.",
        options: [],
        questions: [{ ...part, type: "single_choice", prompt: "Chọn.", answers, score: null }],
      });
    const after = carryOver(passage(["B"]), passage([]));
    expect(after.answerKey).toMatchObject({ type: "reading" });
    if (after.content.type !== "reading" || after.answerKey.type !== "reading") return;
    const { content } = after.content.questions[0]!;
    expect(chosen({ content, answerKey: after.answerKey.answers[0]!.key })).toBe(1);
  });
});
