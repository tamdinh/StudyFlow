import { describe, expect, it } from "vitest";
import {
  answerFits,
  isAnswered,
  questionContentSchema,
  richTextFromPlain,
  type StudentAnswer,
} from "./index.ts";

const prompt = richTextFromPlain("?");
const parts = (...ids: string[]) => ids.map((id) => ({ id, content: richTextFromPlain(id) }));
const content = (fields: Record<string, unknown>) =>
  questionContentSchema.parse({ schemaVersion: 1, prompt, ...fields });

const matching = content({ type: "matching", left: parts("a", "b"), right: parts("x", "y") });
const ordering = content({ type: "ordering", items: parts("a", "b") });
const reading = content({
  type: "reading",
  questions: [
    { id: "q1", score: 1, content: { schemaVersion: 1, type: "true_false", prompt } },
    { id: "q2", score: 1, content: { schemaVersion: 1, type: "essay", prompt } },
  ],
});

describe("answerFits", () => {
  it("refuses another type, and parts that the question does not have", () => {
    const options = content({ type: "single_choice", options: parts("a", "b") });
    expect(answerFits(options, { type: "single_choice", optionId: "a" })).toBe(true);
    expect(answerFits(options, { type: "single_choice", optionId: "z" })).toBe(false);
    expect(answerFits(options, { type: "essay", text: "a" })).toBe(false);
    expect(answerFits(ordering, { type: "ordering", order: ["a", "a"] })).toBe(false);
    expect(answerFits(ordering, { type: "ordering", order: ["a"] })).toBe(false);
    const answer = (id: string): StudentAnswer => ({
      type: "reading",
      answers: [{ id, answer: { type: "true_false", value: true } }],
    });
    expect(answerFits(reading, answer("q1"))).toBe(true);
    expect(answerFits(reading, answer("q2"))).toBe(false);
    expect(answerFits(reading, answer("q3"))).toBe(false);
  });

  it("lets a student match two items with the same one, but one item only once", () => {
    const pair = (leftId: string, rightId: string) => ({ leftId, rightId });
    const answer = (...pairs: { leftId: string; rightId: string }[]): StudentAnswer => ({
      type: "matching",
      pairs,
    });
    expect(answerFits(matching, answer(pair("a", "x"), pair("b", "x")))).toBe(true);
    expect(answerFits(matching, answer(pair("a", "x"), pair("a", "y")))).toBe(false);
  });
});

describe("isAnswered", () => {
  it("is true only when nothing is left to fill in", () => {
    expect(isAnswered(matching, null)).toBe(false);
    const pairs = [{ leftId: "a", rightId: "x" }];
    expect(isAnswered(matching, { type: "matching", pairs })).toBe(false);
    const first = { id: "q1", answer: { type: "true_false", value: false } } as const;
    const second = { id: "q2", answer: { type: "essay", text: " " } } as const;
    expect(isAnswered(reading, { type: "reading", answers: [first] })).toBe(false);
    expect(isAnswered(reading, { type: "reading", answers: [first, second] })).toBe(false);
    expect(
      isAnswered(reading, {
        type: "reading",
        answers: [first, { id: "q2", answer: { type: "essay", text: "Có" } }],
      }),
    ).toBe(true);
  });
});
