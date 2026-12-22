import {
  answerKeySchema,
  questionContentSchema,
  richTextFromPlain,
  type StudentAnswer,
} from "@studyflow/question-schema";
import { describe, expect, it } from "vitest";
import { gradeAnswer, outcomeOf, sumScores } from "./index.ts";

const prompt = richTextFromPlain("?");
const parts = (...ids: string[]) => ids.map((id) => ({ id, content: richTextFromPlain(id) }));
const base = { schemaVersion: 1 };

function grade(
  content: Record<string, unknown>,
  key: Record<string, unknown>,
  answer: StudentAnswer | null,
  maxScore = 1,
) {
  return gradeAnswer(
    questionContentSchema.parse({ ...base, prompt, ...content }),
    answerKeySchema.parse({ ...base, explanation: null, type: content.type, ...key }),
    answer,
    maxScore,
  );
}
const scoreOf = (...args: Parameters<typeof grade>) => grade(...args)[0]!.score;

describe("choices", () => {
  const single = { type: "single_choice", options: parts("a", "b") };
  const multiple = { type: "multiple_choice", options: parts("a", "b", "c", "d") };
  const choose = (...optionIds: string[]): StudentAnswer => ({
    type: "multiple_choice",
    optionIds,
  });

  it("gives a single choice everything or nothing", () => {
    const key = { correctOptionId: "a" };
    expect(scoreOf(single, key, { type: "single_choice", optionId: "a" }, 2)).toBe(2);
    expect(scoreOf(single, key, { type: "single_choice", optionId: "b" }, 2)).toBe(0);
  });

  it("needs exactly the right options for full marks", () => {
    const key = { correctOptionIds: ["a", "b"], scoring: "all_or_nothing" };
    expect(scoreOf(multiple, key, choose("b", "a"))).toBe(1);
    expect(scoreOf(multiple, key, choose("a"))).toBe(0);
    expect(scoreOf(multiple, key, choose("a", "b", "c"))).toBe(0);
  });

  it("takes wrong options off a partial score, but never below zero", () => {
    const key = { correctOptionIds: ["a", "b"], scoring: "partial" };
    expect(scoreOf(multiple, key, choose("a"))).toBe(0.5);
    expect(scoreOf(multiple, key, choose("a", "b", "c"))).toBe(0.5);
    expect(scoreOf(multiple, key, choose("a", "b", "c", "d"))).toBe(0);
    expect(scoreOf(multiple, key, choose("c", "d"))).toBe(0);
  });

  it("grades true and false", () => {
    const question = { type: "true_false" };
    expect(scoreOf(question, { correct: false }, { type: "true_false", value: false })).toBe(1);
    expect(scoreOf(question, { correct: false }, { type: "true_false", value: true })).toBe(0);
  });
});

describe("fill in the blank", () => {
  const blank = (id: string) => ({ type: "blank", attrs: { id } });
  const content = {
    type: "fill_blank",
    prompt: { type: "doc", content: [{ type: "paragraph", content: [blank("x"), blank("y")] }] },
  };
  const key = (caseSensitive: boolean, scoring = "all_or_nothing") => ({
    blanks: [
      { id: "x", accepted: ["Hà Nội", "HN"] },
      { id: "y", accepted: ["don't"] },
    ],
    caseSensitive,
    scoring,
  });
  const fill = (x: string, y: string): StudentAnswer => ({
    type: "fill_blank",
    blanks: [
      { id: "x", text: x },
      { id: "y", text: y },
    ],
  });

  it("ignores spaces, curly apostrophes, how accents are encoded and, if allowed, case", () => {
    const typed = fill("  hà   nội ".normalize("NFD"), "Don’t");
    expect(scoreOf(content, key(false), typed)).toBe(1);
    expect(scoreOf(content, key(true), typed)).toBe(0);
    expect(scoreOf(content, key(true), fill("HN", "don’t"))).toBe(1);
  });

  it("does not ignore accents", () => {
    expect(scoreOf(content, key(false), fill("Ha Noi", "don't"))).toBe(0);
  });

  it("can score each blank", () => {
    expect(grade(content, key(false, "partial"), fill("hn", ""))).toEqual([
      { partId: null, maxScore: 1, score: 0.5, outcome: "partial" },
    ]);
  });
});

describe("numbers", () => {
  const content = { type: "numeric", unit: "cm" };
  const answer = (text: string): StudentAnswer => ({ type: "numeric", text });

  it.each([
    ["3,5", 0, 1],
    ["3.50", 0, 1],
    ["3,6", 0, 0],
    ["3,6", 0.1, 1],
    ["3,61", 0.1, 0],
    ["ba", 0.1, 0],
  ])("grades %j with a tolerance of %d", (text, tolerance, expected) => {
    expect(scoreOf(content, { value: 3.5, tolerance }, answer(text))).toBe(expected);
  });
});

describe("pairs and order", () => {
  it("scores each pair, and gives nothing for using one item twice", () => {
    const content = { type: "matching", left: parts("l1", "l2"), right: parts("r1", "r2") };
    const key = {
      pairs: [
        { leftId: "l1", rightId: "r1" },
        { leftId: "l2", rightId: "r2" },
      ],
      scoring: "partial",
    };
    const pairs = [
      { leftId: "l1", rightId: "r1" },
      { leftId: "l2", rightId: "r1" },
    ];
    expect(scoreOf(content, key, { type: "matching", pairs })).toBe(0.5);
    expect(
      scoreOf(content, { ...key, scoring: "all_or_nothing" }, { type: "matching", pairs }),
    ).toBe(0);
    expect(scoreOf(content, key, { type: "matching", pairs: key.pairs })).toBe(1);
  });

  it("scores the items that are in their place, to two decimals", () => {
    const content = { type: "ordering", items: parts("a", "b", "c") };
    const key = { order: ["c", "a", "b"], scoring: "partial" };
    expect(scoreOf(content, key, { type: "ordering", order: ["c", "a", "b"] })).toBe(1);
    expect(scoreOf(content, key, { type: "ordering", order: ["c", "b", "a"] })).toBe(0.33);
  });
});

describe("what a person grades", () => {
  const essay = { type: "essay" };
  const key = { sampleAnswer: null };

  it("waits, unless there is nothing to read", () => {
    expect(grade(essay, key, { type: "essay", text: "Bài làm" }, 5)).toEqual([
      { partId: null, maxScore: 5, score: null, outcome: "pending" },
    ]);
    expect(grade(essay, key, { type: "essay", text: "  " }, 5)[0]).toMatchObject({
      score: 0,
      outcome: "unanswered",
    });
  });

  it("names the outcome of the score they give", () => {
    expect([outcomeOf(2, 2), outcomeOf(1, 2), outcomeOf(0, 2)]).toEqual([
      "correct",
      "partial",
      "incorrect",
    ]);
  });
});

it("grades each question of a passage with its own score", () => {
  const child = (id: string, score: number, type: string) => ({
    id,
    score,
    content: { ...base, type, prompt },
  });
  const content = {
    type: "reading",
    questions: [
      child("q1", 0.5, "true_false"),
      child("q2", 2, "essay"),
      child("q3", 1, "true_false"),
    ],
  };
  const key = {
    answers: [
      { id: "q1", key: { ...base, type: "true_false", explanation: null, correct: true } },
      { id: "q2", key: { ...base, type: "essay", explanation: null, sampleAnswer: null } },
      { id: "q3", key: { ...base, type: "true_false", explanation: null, correct: true } },
    ],
  };
  const answer: StudentAnswer = {
    type: "reading",
    answers: [
      { id: "q1", answer: { type: "true_false", value: true } },
      { id: "q2", answer: { type: "essay", text: "Vì trời mưa" } },
    ],
  };
  expect(grade(content, key, answer, 3.5)).toEqual([
    { partId: "q1", maxScore: 0.5, score: 0.5, outcome: "correct" },
    { partId: "q2", maxScore: 2, score: null, outcome: "pending" },
    { partId: "q3", maxScore: 1, score: 0, outcome: "unanswered" },
  ]);
  expect(grade(content, key, null, 3.5).map(({ outcome }) => outcome)).toEqual(
    Array(3).fill("unanswered"),
  );
});

it("adds scores without rounding errors", () => {
  expect(sumScores([0.1, 0.2, 0.7])).toBe(1);
  expect(sumScores([])).toBe(0);
});
