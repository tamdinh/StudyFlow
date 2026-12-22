import type { AnswerKey, QuestionBody, QuestionContent } from "./question.ts";
import { blankIds } from "./rich-text.ts";
import { fingerprint, isEmptyRichText } from "./text.ts";

export type ProblemCode =
  | "promptEmpty"
  | "tooFewParts"
  | "partEmpty"
  | "partsRepeated"
  | "noCorrectAnswer"
  | "noBlanks"
  | "blankWithoutAnswer"
  | "noSubquestions";

/** What keeps a question from being published. `question` counts from 1, within a reading passage. */
export type Problem = { code: ProblemCode; question?: number };

function partProblems(lists: { content: QuestionContent["prompt"] }[][]): ProblemCode[] {
  const problems: ProblemCode[] = [];
  if (lists.some((list) => list.length < 2)) problems.push("tooFewParts");
  const texts = lists.map((list) => list.map(({ content }) => fingerprint(content)));
  if (texts.flat().includes("")) problems.push("partEmpty");
  const isRepeated = (list: string[]) => {
    const filled = list.filter(Boolean);
    return new Set(filled).size < filled.length;
  };
  if (texts.some(isRepeated)) problems.push("partsRepeated");
  return problems;
}

function ownProblems(content: QuestionContent, key: AnswerKey): ProblemCode[] {
  const problems: ProblemCode[] = isEmptyRichText(content.prompt) ? ["promptEmpty"] : [];
  const needAnswer = (hasAnswer: boolean) => {
    if (!hasAnswer) problems.push("noCorrectAnswer");
  };
  switch (content.type) {
    case "single_choice":
      problems.push(...partProblems([content.options]));
      needAnswer(key.type === content.type && key.correctOptionId !== null);
      break;
    case "multiple_choice":
      problems.push(...partProblems([content.options]));
      needAnswer(key.type === content.type && key.correctOptionIds.length > 0);
      break;
    case "true_false":
      needAnswer(key.type === content.type && key.correct !== null);
      break;
    case "numeric":
      needAnswer(key.type === content.type && key.value !== null);
      break;
    case "fill_blank": {
      const blanks = blankIds(content.prompt);
      const answered = (id: string) =>
        key.type === content.type &&
        key.blanks.some((blank) => blank.id === id && blank.accepted.length > 0);
      if (blanks.length === 0) problems.push("noBlanks");
      else if (!blanks.every(answered)) problems.push("blankWithoutAnswer");
      break;
    }
    case "matching":
      problems.push(...partProblems([content.left, content.right]));
      needAnswer(key.type === content.type && key.pairs.length === content.left.length);
      break;
    case "ordering":
      problems.push(...partProblems([content.items]));
      needAnswer(key.type === content.type && key.order.length === content.items.length);
      break;
    case "reading":
      if (content.questions.length === 0) problems.push("noSubquestions");
      break;
    // A person grades these, so they need no correct answer.
    case "short_answer":
    case "essay":
      break;
  }
  return problems;
}

/** Empty when the question can be published. */
export function findProblems({ content, answerKey }: QuestionBody): Problem[] {
  const problems: Problem[] = ownProblems(content, answerKey).map((code) => ({ code }));
  if (content.type === "reading" && answerKey.type === "reading") {
    content.questions.forEach((child, index) => {
      const answer = answerKey.answers.find(({ id }) => id === child.id);
      if (!answer) return;
      for (const code of ownProblems(child.content, answer.key)) {
        problems.push({ code, question: index + 1 });
      }
    });
  }
  return problems;
}
