import type { QuestionContent } from "@studyflow/question-schema";

/** The rules of an exam. Pure functions: whoever calls them brings the data and the time. */

export const examModes = ["practice", "timed", "homework"] as const;
export type ExamMode = (typeof examModes)[number];

export const examProblemCodes = [
  "noQuestions",
  "emptySection",
  "durationMissing",
  "endBeforeStart",
] as const;
export type ExamProblem = (typeof examProblemCodes)[number];

export type ExamOutline = {
  mode: ExamMode;
  durationMinutes: number | null;
  startsAt: Date | null;
  endsAt: Date | null;
  sections: { questions: unknown[] }[];
};

/** What keeps an exam from being published. Empty when nothing does. */
export function findExamProblems(exam: ExamOutline): ExamProblem[] {
  const problems: ExamProblem[] = [];
  const isEmpty = exam.sections.every(({ questions }) => questions.length === 0);
  if (isEmpty) problems.push("noQuestions");
  else if (exam.sections.some(({ questions }) => questions.length === 0)) {
    problems.push("emptySection");
  }
  if (exam.mode === "timed" && exam.durationMinutes === null) problems.push("durationMissing");
  if (exam.startsAt && exam.endsAt && exam.endsAt <= exam.startsAt) problems.push("endBeforeStart");
  return problems;
}

const earliest = (...dates: (Date | null)[]) => {
  const times = dates.filter((date) => date !== null).map((date) => date.getTime());
  return times.length > 0 ? new Date(Math.min(...times)) : null;
};

/** When an assignment closes: at its own deadline or at the end of the exam, whichever is first. */
export const closingTime = (exam: { endsAt: Date | null }, assignment: { dueAt: Date | null }) =>
  earliest(exam.endsAt, assignment.dueAt);

/** Fixed when an attempt starts. Null when nothing limits it. */
export const attemptDeadline = (
  startedAt: Date,
  durationMinutes: number | null,
  closesAt: Date | null,
) =>
  earliest(
    durationMinutes === null ? null : new Date(startedAt.getTime() + durationMinutes * 60_000),
    closesAt,
  );

export type Availability = "open" | "notYet" | "closed" | "noAttemptsLeft";

/** Whether a student can start a new attempt now. */
export function availability(
  assignment: {
    startsAt: Date | null;
    closesAt: Date | null;
    /** Null for no limit. */
    maxAttempts: number | null;
    attemptCount: number;
  },
  now: Date,
): Availability {
  const { startsAt, closesAt, maxAttempts, attemptCount } = assignment;
  if (closesAt && now >= closesAt) return "closed";
  if (maxAttempts !== null && attemptCount >= maxAttempts) return "noAttemptsLeft";
  if (startsAt && now < startsAt) return "notYet";
  return "open";
}

/**
 * How long after the deadline the server still accepts what was sent before it. It covers a slow
 * connection. The student's clock runs out at the deadline itself.
 */
export const GRACE_MS = 10_000;

export const isOver = (deadlineAt: Date | null, now: Date) =>
  deadlineAt !== null && now.getTime() > deadlineAt.getTime() + GRACE_MS;

/** From 0 up to, but not including, 1. `Math.random` fits. */
export type Random = () => number;

export function shuffled<Item>(items: readonly Item[], random: Random): Item[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other]!, result[index]!];
  }
  return result;
}

/**
 * Only options have an order that means nothing. Matching and ordering questions already hide
 * theirs, and "true" and "false" stay where everyone expects them.
 */
export function shuffleOptions(content: QuestionContent, random: Random): QuestionContent {
  switch (content.type) {
    case "single_choice":
    case "multiple_choice":
      return { ...content, options: shuffled(content.options, random) };
    case "reading":
      return {
        ...content,
        questions: content.questions.map((child) => ({
          ...child,
          content: shuffleOptions(child.content, random) as typeof child.content,
        })),
      };
    default:
      return content;
  }
}

/** The questions as one student gets them. Sections keep their order, and their questions. */
export function arrangeQuestions<Question extends { content: QuestionContent }>(
  sections: { questions: Question[] }[],
  options: { shuffleQuestions: boolean; shuffleOptions: boolean },
  random: Random = Math.random,
): Question[] {
  return sections.flatMap(({ questions }) => {
    const ordered = options.shuffleQuestions ? shuffled(questions, random) : questions;
    if (!options.shuffleOptions) return ordered;
    return ordered.map((question) => ({
      ...question,
      content: shuffleOptions(question.content, random),
    }));
  });
}

/** Null when the exam has no pass mark. */
export const hasPassed = (score: number, maxScore: number, passingPercent: number | null) =>
  passingPercent === null ? null : score * 100 >= maxScore * passingPercent - 1e-9;
