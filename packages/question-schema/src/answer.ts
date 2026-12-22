import { z } from "zod";
import { partIdSchema } from "./ids.ts";
import { MAX_PARTS, type QuestionContent, type SimpleContent } from "./question.ts";
import { blankIds } from "./rich-text.ts";

/**
 * What a student answered: the third document of a question, beside its content and its answer key.
 * An unfinished answer is fine, because it is saved while the student is still working.
 */

export const MAX_ANSWER_LENGTH = 20_000;

const partIds = z.array(partIdSchema).max(MAX_PARTS);

const simpleAnswers = [
  z.object({ type: z.literal("single_choice"), optionId: partIdSchema }),
  z.object({ type: z.literal("multiple_choice"), optionIds: partIds }),
  z.object({ type: z.literal("true_false"), value: z.boolean() }),
  z.object({
    type: z.literal("fill_blank"),
    blanks: z.array(z.object({ id: partIdSchema, text: z.string().max(200) })).max(MAX_PARTS),
  }),
  /** As it was typed. Grading reads the number. */
  z.object({ type: z.literal("numeric"), text: z.string().max(40) }),
  z.object({
    type: z.literal("matching"),
    pairs: z.array(z.object({ leftId: partIdSchema, rightId: partIdSchema })).max(MAX_PARTS),
  }),
  z.object({ type: z.literal("ordering"), order: partIds }),
  z.object({ type: z.literal("short_answer"), text: z.string().max(MAX_ANSWER_LENGTH) }),
  z.object({ type: z.literal("essay"), text: z.string().max(MAX_ANSWER_LENGTH) }),
] as const;

export const simpleAnswerSchema = z.discriminatedUnion("type", simpleAnswers);
export type SimpleAnswer = z.infer<typeof simpleAnswerSchema>;

export const studentAnswerSchema = z.discriminatedUnion("type", [
  ...simpleAnswers,
  z.object({
    type: z.literal("reading"),
    answers: z.array(z.object({ id: partIdSchema, answer: simpleAnswerSchema })).max(MAX_PARTS),
  }),
]);
export type StudentAnswer = z.infer<typeof studentAnswerSchema>;

const idsOf = (list: { id: string }[]) => list.map(({ id }) => id);
const within = (ids: string[], allowed: string[]) =>
  new Set(ids).size === ids.length && ids.every((id) => allowed.includes(id));

/** Whether the answer is one to this question: same type, and it names only parts that exist. */
export function answerFits(content: QuestionContent, answer: StudentAnswer): boolean {
  switch (content.type) {
    case "single_choice":
      return answer.type === content.type && idsOf(content.options).includes(answer.optionId);
    case "multiple_choice":
      return answer.type === content.type && within(answer.optionIds, idsOf(content.options));
    case "fill_blank":
      return answer.type === content.type && within(idsOf(answer.blanks), blankIds(content.prompt));
    case "matching":
      return (
        answer.type === content.type &&
        within(
          answer.pairs.map(({ leftId }) => leftId),
          idsOf(content.left),
        ) &&
        // Two items on the left may get the same one on the right: that is wrong, not impossible.
        answer.pairs.every(({ rightId }) => idsOf(content.right).includes(rightId))
      );
    case "ordering":
      return (
        answer.type === content.type &&
        answer.order.length === content.items.length &&
        within(answer.order, idsOf(content.items))
      );
    case "reading":
      return (
        answer.type === content.type &&
        within(idsOf(answer.answers), idsOf(content.questions)) &&
        content.questions.every(({ id, content: child }) => {
          const own = answer.answers.find((candidate) => candidate.id === id);
          return !own || answerFits(child, own.answer);
        })
      );
    default:
      return answer.type === content.type;
  }
}

function isSimpleAnswered(content: SimpleContent, answer: SimpleAnswer): boolean {
  switch (answer.type) {
    case "multiple_choice":
      return answer.optionIds.length > 0;
    case "fill_blank":
      return (
        content.type === "fill_blank" &&
        blankIds(content.prompt).every((id) =>
          answer.blanks.some((blank) => blank.id === id && blank.text.trim() !== ""),
        )
      );
    case "matching":
      return content.type === "matching" && answer.pairs.length === content.left.length;
    case "numeric":
    case "short_answer":
    case "essay":
      return answer.text.trim() !== "";
    default:
      return true;
  }
}

/** Whether nothing is left to fill in. Says nothing about the answer being right. */
export function isAnswered(content: QuestionContent, answer: StudentAnswer | null): boolean {
  if (!answer) return false;
  if (content.type !== "reading") {
    return answer.type !== "reading" && isSimpleAnswered(content, answer);
  }
  return (
    answer.type === "reading" &&
    content.questions.every(({ id, content: child }) => {
      const own = answer.answers.find((candidate) => candidate.id === id);
      return !!own && isSimpleAnswered(child, own.answer);
    })
  );
}
