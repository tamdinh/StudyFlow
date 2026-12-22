import { z } from "zod";
import { partIdSchema } from "./ids.ts";
import { blankIds, emptyRichText, richTextSchema, type RichText } from "./rich-text.ts";
import { isEmptyRichText } from "./text.ts";

/**
 * A question is two documents. `content` is what a student may see. `answerKey` holds the correct
 * answer, the grading rules and the explanation, and stays on the server until results are released.
 *
 * Both schemas accept an unfinished question, such as one without a correct answer, because a draft
 * can be saved at any time. `findProblems` says what is missing before it can be published.
 */

/** Raise it when old rows would no longer parse, and convert them when they are read. */
export const QUESTION_SCHEMA_VERSION = 1;
const schemaVersion = z.literal(QUESTION_SCHEMA_VERSION);

export const simpleQuestionTypes = [
  "single_choice",
  "multiple_choice",
  "true_false",
  "fill_blank",
  "numeric",
  "matching",
  "ordering",
  "short_answer",
  "essay",
] as const;
export const questionTypes = [...simpleQuestionTypes, "reading"] as const;
export type SimpleQuestionType = (typeof simpleQuestionTypes)[number];
export type QuestionType = (typeof questionTypes)[number];

export const MAX_PARTS = 20;
export const MAX_SCORE = 1000;

export const scoreSchema = z.number().positive().max(MAX_SCORE).multipleOf(0.01);

const partSchema = z.object({ id: partIdSchema, content: richTextSchema });
export type QuestionPart = z.infer<typeof partSchema>;
const parts = z.array(partSchema).max(MAX_PARTS);
/** Stored by id, so that the order says nothing about the answer. */
const unorderedParts = parts.transform((list) =>
  [...list].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
);

const prompt = richTextSchema;

const simpleContents = [
  z.object({ schemaVersion, type: z.literal("single_choice"), prompt, options: parts }),
  z.object({ schemaVersion, type: z.literal("multiple_choice"), prompt, options: parts }),
  z.object({ schemaVersion, type: z.literal("true_false"), prompt }),
  z.object({ schemaVersion, type: z.literal("fill_blank"), prompt }),
  z.object({ schemaVersion, type: z.literal("numeric"), prompt, unit: z.string().trim().max(30) }),
  z.object({
    schemaVersion,
    type: z.literal("matching"),
    prompt,
    left: parts,
    right: unorderedParts,
  }),
  z.object({ schemaVersion, type: z.literal("ordering"), prompt, items: unorderedParts }),
  z.object({ schemaVersion, type: z.literal("short_answer"), prompt }),
  z.object({ schemaVersion, type: z.literal("essay"), prompt }),
] as const;

export const simpleContentSchema = z.discriminatedUnion("type", simpleContents);
export type SimpleContent = z.infer<typeof simpleContentSchema>;

export const questionContentSchema = z.discriminatedUnion("type", [
  ...simpleContents,
  z.object({
    schemaVersion,
    type: z.literal("reading"),
    /** The passage. */
    prompt,
    questions: z
      .array(z.object({ id: partIdSchema, score: scoreSchema, content: simpleContentSchema }))
      .max(MAX_PARTS),
  }),
]);
export type QuestionContent = z.infer<typeof questionContentSchema>;

/** Whether part of the answer earns part of the score. */
const scoring = z.enum(["all_or_nothing", "partial"]);
export type Scoring = z.infer<typeof scoring>;

const explanation = richTextSchema.nullable();
const partIds = z.array(partIdSchema).max(MAX_PARTS);

const simpleKeys = [
  z.object({
    schemaVersion,
    type: z.literal("single_choice"),
    explanation,
    correctOptionId: partIdSchema.nullable(),
  }),
  z.object({
    schemaVersion,
    type: z.literal("multiple_choice"),
    explanation,
    correctOptionIds: partIds,
    scoring,
  }),
  z.object({
    schemaVersion,
    type: z.literal("true_false"),
    explanation,
    correct: z.boolean().nullable(),
  }),
  z.object({
    schemaVersion,
    type: z.literal("fill_blank"),
    explanation,
    blanks: z
      .array(
        z.object({
          id: partIdSchema,
          /** Any of these is right. Spaces around and between words are never compared exactly. */
          accepted: z.array(z.string().trim().min(1).max(200)).max(20),
        }),
      )
      .max(MAX_PARTS),
    caseSensitive: z.boolean(),
    scoring,
  }),
  z.object({
    schemaVersion,
    type: z.literal("numeric"),
    explanation,
    value: z.number().nullable(),
    /** The largest accepted distance from `value`. */
    tolerance: z.number().min(0),
  }),
  z.object({
    schemaVersion,
    type: z.literal("matching"),
    explanation,
    pairs: z.array(z.object({ leftId: partIdSchema, rightId: partIdSchema })).max(MAX_PARTS),
    scoring,
  }),
  z.object({
    schemaVersion,
    type: z.literal("ordering"),
    explanation,
    order: partIds,
    scoring,
  }),
  z.object({
    schemaVersion,
    type: z.literal("short_answer"),
    explanation,
    sampleAnswer: richTextSchema.nullable(),
  }),
  z.object({
    schemaVersion,
    type: z.literal("essay"),
    explanation,
    sampleAnswer: richTextSchema.nullable(),
  }),
] as const;

export const simpleKeySchema = z.discriminatedUnion("type", simpleKeys);
export type SimpleKey = z.infer<typeof simpleKeySchema>;

export const answerKeySchema = z.discriminatedUnion("type", [
  ...simpleKeys,
  z.object({
    schemaVersion,
    type: z.literal("reading"),
    explanation,
    answers: z.array(z.object({ id: partIdSchema, key: simpleKeySchema })).max(MAX_PARTS),
  }),
]);
export type AnswerKey = z.infer<typeof answerKeySchema>;

const isUnique = (ids: string[]) => new Set(ids).size === ids.length;
const within = (ids: string[], allowed: string[]) =>
  isUnique(ids) && ids.every((id) => allowed.includes(id));
const idsOf = (list: { id: string }[]) => list.map(({ id }) => id);

/** Whether the key belongs to the content: same type, and it names only parts that exist. */
function keyFits(content: QuestionContent, key: AnswerKey): boolean {
  switch (content.type) {
    case "single_choice":
      return (
        key.type === content.type &&
        isUnique(idsOf(content.options)) &&
        (key.correctOptionId === null || idsOf(content.options).includes(key.correctOptionId))
      );
    case "multiple_choice":
      return (
        key.type === content.type &&
        isUnique(idsOf(content.options)) &&
        within(key.correctOptionIds, idsOf(content.options))
      );
    case "fill_blank": {
      const blanks = blankIds(content.prompt);
      return key.type === content.type && isUnique(blanks) && within(idsOf(key.blanks), blanks);
    }
    case "matching":
      return (
        key.type === content.type &&
        isUnique(idsOf([...content.left, ...content.right])) &&
        within(
          key.pairs.map(({ leftId }) => leftId),
          idsOf(content.left),
        ) &&
        within(
          key.pairs.map(({ rightId }) => rightId),
          idsOf(content.right),
        )
      );
    case "ordering":
      return (
        key.type === content.type &&
        isUnique(idsOf(content.items)) &&
        within(key.order, idsOf(content.items))
      );
    case "reading":
      return (
        key.type === content.type &&
        isUnique(idsOf(content.questions)) &&
        within(idsOf(key.answers), idsOf(content.questions)) &&
        content.questions.every(({ id, content: child }) => {
          const answer = key.answers.find((candidate) => candidate.id === id);
          return !!answer && keyFits(child, answer.key);
        })
      );
    default:
      return key.type === content.type;
  }
}

/** Content and key together. The only way in, for the editor and for every import. */
export const questionBodySchema = z
  .object({ content: questionContentSchema, answerKey: answerKeySchema })
  .refine(({ content, answerKey }) => keyFits(content, answerKey), {
    message: "The answer key does not fit the content",
  });
export type QuestionBody = z.infer<typeof questionBodySchema>;

export type SimpleBody = { content: SimpleContent; answerKey: SimpleKey };

export function emptyBody(type: SimpleQuestionType): SimpleBody;
export function emptyBody(type: QuestionType): QuestionBody;
export function emptyBody(type: QuestionType): QuestionBody {
  const base = { schemaVersion: QUESTION_SCHEMA_VERSION, prompt: emptyRichText() } as const;
  const key = { schemaVersion: QUESTION_SCHEMA_VERSION, explanation: null } as const;
  const scoring = "all_or_nothing" as const;
  switch (type) {
    case "single_choice":
      return {
        content: { ...base, type, options: [] },
        answerKey: { ...key, type, correctOptionId: null },
      };
    case "multiple_choice":
      return {
        content: { ...base, type, options: [] },
        answerKey: { ...key, type, correctOptionIds: [], scoring },
      };
    case "true_false":
      return { content: { ...base, type }, answerKey: { ...key, type, correct: null } };
    case "fill_blank":
      return {
        content: { ...base, type },
        answerKey: { ...key, type, blanks: [], caseSensitive: false, scoring },
      };
    case "numeric":
      return {
        content: { ...base, type, unit: "" },
        answerKey: { ...key, type, value: null, tolerance: 0 },
      };
    case "matching":
      return {
        content: { ...base, type, left: [], right: [] },
        answerKey: { ...key, type, pairs: [], scoring },
      };
    case "ordering":
      return {
        content: { ...base, type, items: [] },
        answerKey: { ...key, type, order: [], scoring },
      };
    case "short_answer":
    case "essay":
      return { content: { ...base, type }, answerKey: { ...key, type, sampleAnswer: null } };
    case "reading":
      return {
        content: { ...base, type, questions: [] },
        answerKey: { ...key, type, answers: [] },
      };
  }
}

/**
 * Drops what editing leaves behind in an answer key: an empty explanation, answers to blanks that
 * are no longer in the text, and empty lines. Without this the body may not parse.
 */
export function tidyBody({ content, answerKey }: QuestionBody): QuestionBody {
  const key = { ...answerKey, explanation: orNull(answerKey.explanation) };
  if (key.type === "short_answer" || key.type === "essay") {
    return { content, answerKey: { ...key, sampleAnswer: orNull(key.sampleAnswer) } };
  }
  if (key.type === "fill_blank") {
    const present = blankIds(content.prompt);
    const blanks = key.blanks
      .filter(({ id }) => present.includes(id))
      .map(({ id, accepted }) => ({
        id,
        accepted: accepted.map((answer) => answer.trim()).filter(Boolean),
      }));
    return { content, answerKey: { ...key, blanks } };
  }
  if (content.type === "reading" && key.type === "reading") {
    const answers = key.answers.map((answer) => {
      const child = content.questions.find(({ id }) => id === answer.id);
      if (!child) return answer;
      const tidy = tidyBody({ content: child.content, answerKey: answer.key });
      return { ...answer, key: tidy.answerKey as SimpleKey };
    });
    return { content, answerKey: { ...key, answers } };
  }
  return { content, answerKey: key };
}

const orNull = (doc: RichText | null) => (doc && isEmptyRichText(doc) ? null : doc);
