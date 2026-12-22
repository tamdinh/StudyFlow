import { questionContentSchema, richTextFromPlain } from "@studyflow/question-schema";
import { describe, expect, it } from "vitest";
import {
  arrangeQuestions,
  attemptDeadline,
  availability,
  closingTime,
  findExamProblems,
  hasPassed,
  isOver,
  type ExamOutline,
} from "./index.ts";

const at = (time: string) => new Date(`2026-01-01T${time}Z`);

describe("findExamProblems", () => {
  const exam: ExamOutline = {
    mode: "timed",
    durationMinutes: 45,
    startsAt: null,
    endsAt: null,
    sections: [{ questions: [1] }],
  };
  it("accepts a finished exam and names what is missing in others", () => {
    expect(findExamProblems(exam)).toEqual([]);
    expect(findExamProblems({ ...exam, sections: [] })).toEqual(["noQuestions"]);
    expect(findExamProblems({ ...exam, sections: [{ questions: [] }] })).toEqual(["noQuestions"]);
    expect(
      findExamProblems({ ...exam, sections: [{ questions: [1] }, { questions: [] }] }),
    ).toEqual(["emptySection"]);
    expect(findExamProblems({ ...exam, durationMinutes: null })).toEqual(["durationMissing"]);
    expect(findExamProblems({ ...exam, mode: "homework", durationMinutes: null })).toEqual([]);
    expect(findExamProblems({ ...exam, startsAt: at("10:00:00"), endsAt: at("10:00:00") })).toEqual(
      ["endBeforeStart"],
    );
  });
});

describe("time", () => {
  it("closes an assignment at whichever limit comes first", () => {
    expect(closingTime({ endsAt: null }, { dueAt: null })).toBeNull();
    expect(closingTime({ endsAt: at("12:00:00") }, { dueAt: null })).toEqual(at("12:00:00"));
    expect(closingTime({ endsAt: at("12:00:00") }, { dueAt: at("11:00:00") })).toEqual(
      at("11:00:00"),
    );
  });

  it("gives an attempt its full time, unless the assignment closes before", () => {
    expect(attemptDeadline(at("10:00:00"), 45, null)).toEqual(at("10:45:00"));
    expect(attemptDeadline(at("10:00:00"), 45, at("10:30:00"))).toEqual(at("10:30:00"));
    expect(attemptDeadline(at("10:00:00"), null, null)).toBeNull();
  });

  it("allows ten seconds for what was sent in time", () => {
    expect(isOver(at("10:00:00"), at("10:00:10"))).toBe(false);
    expect(isOver(at("10:00:00"), at("10:00:11"))).toBe(true);
    expect(isOver(null, at("10:00:11"))).toBe(false);
  });
});

it("says whether an attempt can start", () => {
  const assignment = {
    startsAt: at("10:00:00"),
    closesAt: at("12:00:00"),
    maxAttempts: 1,
    attemptCount: 0,
  };
  expect(availability(assignment, at("09:59:59"))).toBe("notYet");
  expect(availability(assignment, at("10:00:00"))).toBe("open");
  expect(availability(assignment, at("12:00:00"))).toBe("closed");
  expect(availability({ ...assignment, attemptCount: 1 }, at("11:00:00"))).toBe("noAttemptsLeft");
  expect(
    availability(
      { startsAt: null, closesAt: null, maxAttempts: null, attemptCount: 99 },
      at("11:00:00"),
    ),
  ).toBe("open");
});

describe("arrangeQuestions", () => {
  const part = (id: string) => ({ id, content: richTextFromPlain(id) });
  const question = (id: string) => ({
    id,
    content: questionContentSchema.parse({
      schemaVersion: 1,
      type: "single_choice",
      prompt: richTextFromPlain(id),
      options: [part("a"), part("b"), part("c")],
    }),
  });
  const sections = [
    { questions: [question("1"), question("2"), question("3")] },
    { questions: [question("4"), question("5")] },
  ];
  const ids = (list: { id: string }[]) => list.map(({ id }) => id);

  it("keeps the author's order when nothing is shuffled", () => {
    const fixed = arrangeQuestions(sections, { shuffleQuestions: false, shuffleOptions: false });
    expect(ids(fixed)).toEqual(["1", "2", "3", "4", "5"]);
    expect(fixed[0]).toEqual(sections[0]!.questions[0]);
  });

  it("shuffles within sections, and options within questions", () => {
    const mixed = arrangeQuestions(
      sections,
      { shuffleQuestions: true, shuffleOptions: true },
      () => 0,
    );
    expect(ids(mixed)).toEqual(["2", "3", "1", "5", "4"]);
    const { content } = mixed[0]!;
    expect(content.type === "single_choice" && ids(content.options)).toEqual(["b", "c", "a"]);
  });
});

it("compares the score with the pass mark", () => {
  expect(hasPassed(5, 10, 50)).toBe(true);
  expect(hasPassed(4.99, 10, 50)).toBe(false);
  expect(hasPassed(0, 10, null)).toBeNull();
});
