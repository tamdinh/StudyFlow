import { describe, expect, it } from "vitest";
import { answersOf, readAnswer, withAnswers } from "./answer-key.ts";
import { bodyFromExtracted, type ExtractedQuestion } from "./extracted.ts";
import { questionBodySchema, type SimpleBody } from "./question.ts";

function question(overrides: Partial<ExtractedQuestion>): SimpleBody {
  return bodyFromExtracted({
    number: "1",
    type: "short_answer",
    prompt: "Một cộng một bằng mấy?",
    options: [],
    left: [],
    right: [],
    unit: "",
    answers: [],
    explanation: null,
    score: null,
    questions: [],
    ...overrides,
  }).body as SimpleBody;
}

const choice = () => question({ type: "single_choice", options: ["1", "2", "3"] });

/** Applies what someone wrote, and checks that the result can be stored. */
function answered(body: SimpleBody, written: string) {
  const answers = readAnswer(body.content, written);
  if (!answers) return null;
  const changed = withAnswers(body, answers);
  if (!changed) return null;
  expect(questionBodySchema.safeParse(changed).success).toBe(true);
  return { type: changed.content.type, answers: answersOf(changed) };
}

describe("an answer as someone writes it", () => {
  it.each([
    ["B", ["B"]],
    ["b.", ["B"]],
    ["(C)", ["C"]],
    ["B. 2 quả", ["B"]],
  ])("reads the letter of a choice from %s", (written, answers) => {
    expect(answered(choice(), written)).toEqual({ type: "single_choice", answers });
  });

  it.each(["A, C", "AC", "a và c"])("makes %s a question with several answers", (written) => {
    expect(answered(choice(), written)).toEqual({ type: "multiple_choice", answers: ["A", "C"] });
  });

  it.each(["E", "Hai", "12", ""])("does not take %j for a letter", (written) => {
    expect(answered(choice(), written)).toBeNull();
  });

  it("reads true or false in both languages", () => {
    const body = question({ type: "true_false" });
    expect(answered(body, "Đúng")?.answers).toEqual(["true"]);
    expect(answered(body, "S.")?.answers).toEqual(["false"]);
    expect(answered(body, "có lẽ")).toBeNull();
  });

  it("turns a short answer that is a number into a question that grades itself", () => {
    expect(answered(question({}), "3,5.")).toEqual({ type: "numeric", answers: ["3.5"] });
    expect(answered(question({}), "12 quả")).toEqual({
      type: "short_answer",
      answers: ["12 quả"],
    });
  });

  it("leaves the unit out of a number, and keeps another text as a short answer", () => {
    const body = question({ type: "numeric", unit: "cm" });
    expect(answered(body, "12 cm")).toEqual({ type: "numeric", answers: ["12"] });
    expect(answered(body, "1/2")).toEqual({ type: "short_answer", answers: ["1/2 cm"] });
  });

  it("fills every gap, with other spellings after |", () => {
    const body = question({ type: "fill_blank", prompt: "___ và ___" });
    expect(answered(body, "hai|2; ba")).toEqual({ type: "fill_blank", answers: ["hai|2", "ba"] });
    expect(answered(body, "hai")).toBeNull();
  });
});

describe("taking an answer away", () => {
  it("leaves the question without one", () => {
    const body = withAnswers(choice(), ["B"])!;
    expect(answersOf(withAnswers(body, [])!)).toEqual([]);
  });

  it("refuses answers that the question cannot have", () => {
    expect(withAnswers(choice(), ["D"])).toBeNull();
    expect(withAnswers(question({ type: "true_false" }), ["B"])).toBeNull();
  });
});
