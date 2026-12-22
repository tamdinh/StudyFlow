import {
  blankIds,
  parseDecimal,
  type AnswerKey,
  type QuestionContent,
  type Scoring,
  type SimpleAnswer,
  type SimpleContent,
  type SimpleKey,
  type StudentAnswer,
} from "@studyflow/question-schema";

/**
 * Grades answers. Pure functions: they know nothing about exams, people or the database, so another
 * implementation could replace them.
 */

export const outcomes = ["correct", "partial", "incorrect", "unanswered", "pending"] as const;
/** `pending` waits for a person. */
export type Outcome = (typeof outcomes)[number];

export type Grade = {
  /** Which question of a reading passage. Null for any other question. */
  partId: string | null;
  maxScore: number;
  /** Null while it is pending. */
  score: number | null;
  outcome: Outcome;
};

/** Scores have two decimals. */
export const roundScore = (score: number) => Math.round((score + Number.EPSILON) * 100) / 100;
/** Adds in hundredths, so that 0.1 + 0.2 is 0.3. */
export const sumScores = (scores: number[]) =>
  scores.reduce((sum, score) => sum + Math.round(score * 100), 0) / 100;

/** The outcome that a score means, when a person gives it. */
export function outcomeOf(score: number, maxScore: number): Outcome {
  if (score >= maxScore) return "correct";
  return score > 0 ? "partial" : "incorrect";
}

/** Phones type curly apostrophes, and spaces are easy to get wrong. Neither is a mistake. */
function normalize(text: string, caseSensitive: boolean): string {
  const tidy = text
    .normalize("NFC")
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
  return caseSensitive ? tidy : tidy.toLocaleLowerCase("vi");
}

/** From 0 to 1, or null when a person has to decide. */
function correctness(content: SimpleContent, key: SimpleKey, answer: SimpleAnswer): number | null {
  const share = (right: number, total: number, scoring: Scoring) =>
    right === total ? 1 : scoring === "partial" ? Math.max(0, right / total) : 0;

  switch (key.type) {
    case "single_choice":
      return answer.type === key.type && answer.optionId === key.correctOptionId ? 1 : 0;
    case "true_false":
      return answer.type === key.type && answer.value === key.correct ? 1 : 0;
    case "multiple_choice": {
      if (answer.type !== key.type) return 0;
      const right = answer.optionIds.filter((id) => key.correctOptionIds.includes(id)).length;
      const wrong = answer.optionIds.length - right;
      // A wrong choice takes away a right one. Otherwise choosing everything would earn full marks.
      return share(right - wrong, key.correctOptionIds.length, key.scoring);
    }
    case "fill_blank": {
      if (answer.type !== key.type || content.type !== key.type) return 0;
      const blanks = blankIds(content.prompt);
      const right = blanks.filter((id) => {
        const typed = answer.blanks.find((blank) => blank.id === id)?.text ?? "";
        const accepted = key.blanks.find((blank) => blank.id === id)?.accepted ?? [];
        return accepted.some(
          (text) => normalize(text, key.caseSensitive) === normalize(typed, key.caseSensitive),
        );
      }).length;
      return share(right, blanks.length, key.scoring);
    }
    case "numeric": {
      if (answer.type !== key.type || key.value === null) return 0;
      const value = parseDecimal(answer.text);
      if (value === null) return 0;
      // 0.3 - 0.2 is a little more than 0.1 in binary, and must still be within 0.1.
      const slack = 1e-9 * Math.max(1, Math.abs(key.value));
      return Math.abs(value - key.value) <= key.tolerance + slack ? 1 : 0;
    }
    case "matching": {
      if (answer.type !== key.type) return 0;
      const right = key.pairs.filter(({ leftId, rightId }) =>
        answer.pairs.some((pair) => pair.leftId === leftId && pair.rightId === rightId),
      ).length;
      return share(right, key.pairs.length, key.scoring);
    }
    case "ordering": {
      if (answer.type !== key.type) return 0;
      const right = key.order.filter((id, index) => answer.order[index] === id).length;
      return share(right, key.order.length, key.scoring);
    }
    case "short_answer":
    case "essay":
      return null;
  }
}

/** An answer that was cleared again is the same as none. */
function isBlank(answer: SimpleAnswer): boolean {
  switch (answer.type) {
    case "multiple_choice":
      return answer.optionIds.length === 0;
    case "fill_blank":
      return answer.blanks.every(({ text }) => text.trim() === "");
    case "matching":
      return answer.pairs.length === 0;
    case "numeric":
    case "short_answer":
    case "essay":
      return answer.text.trim() === "";
    default:
      return false;
  }
}

function gradeSimple(
  partId: string | null,
  content: SimpleContent,
  key: SimpleKey,
  answer: SimpleAnswer | null,
  maxScore: number,
): Grade {
  if (!answer || isBlank(answer)) return { partId, maxScore, score: 0, outcome: "unanswered" };
  const share = correctness(content, key, answer);
  if (share === null) return { partId, maxScore, score: null, outcome: "pending" };
  const score = roundScore(share * maxScore);
  const outcome = share === 1 ? "correct" : share > 0 ? "partial" : "incorrect";
  return { partId, maxScore, score, outcome };
}

/**
 * One grade for a question, or one for each question of a reading passage, which carry their own
 * scores. `maxScore` is what the whole question is worth in this exam.
 */
export function gradeAnswer(
  content: QuestionContent,
  key: AnswerKey,
  answer: StudentAnswer | null,
  maxScore: number,
): Grade[] {
  if (content.type !== "reading") {
    if (key.type === "reading") throw new Error("The answer key does not fit the question.");
    const own = answer && answer.type !== "reading" ? answer : null;
    return [gradeSimple(null, content, key, own, maxScore)];
  }
  return content.questions.map((child) => {
    const childKey =
      key.type === "reading" ? key.answers.find(({ id }) => id === child.id)?.key : undefined;
    if (!childKey) throw new Error("The answer key does not fit the question.");
    const own =
      answer?.type === "reading" ? answer.answers.find(({ id }) => id === child.id) : undefined;
    return gradeSimple(child.id, child.content, childKey, own?.answer ?? null, child.score);
  });
}
