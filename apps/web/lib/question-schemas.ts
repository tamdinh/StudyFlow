import {
  questionBodySchema,
  questionTypes,
  scoreSchema,
  type Problem,
  type QuestionBody,
} from "@studyflow/question-schema";
import { z } from "zod";
import { displayNameSchema } from "./form-schemas";

export const difficulties = ["easy", "medium", "hard"] as const;
export type Difficulty = (typeof difficulties)[number];

export const questionStatuses = ["draft", "pending_review", "published", "archived"] as const;
export type QuestionStatus = (typeof questionStatuses)[number];

/** Lower case, so that "Ôn tập" and "ôn tập" are one tag. */
export const tagSchema = z
  .string()
  .transform((tag) => tag.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase())
  .pipe(z.string().min(1).max(40));

const optionalText = (max: number) =>
  z
    .string()
    .transform((text) => text.replace(/\s+/g, " ").trim())
    .pipe(z.string().max(max))
    .transform((text) => text || null);

/** What a question is about, apart from what it says. */
export const questionDetailsSchema = z
  .object({
    subjectId: z.uuid(),
    gradeId: z.uuid(),
    curriculumId: z.uuid().nullable(),
    topicId: z.uuid().nullable(),
    subtopicId: z.uuid().nullable(),
    difficulty: z.enum(difficulties),
    source: optionalText(200),
    tags: z
      .array(tagSchema)
      .max(20)
      .transform((tags) => [...new Set(tags)]),
    score: scoreSchema,
    estimatedSeconds: z.number().int().min(1).max(86_400).nullable(),
  })
  .refine(({ curriculumId, topicId, subtopicId }) =>
    topicId ? curriculumId !== null : subtopicId === null,
  );

export const questionInputSchema = z.object({
  details: questionDetailsSchema,
  body: questionBodySchema,
});
export type QuestionInput = z.infer<typeof questionInputSchema>;
/** How many questions one import can bring. */
export const MAX_ROWS = 100;
/** How many questions the exam form lists. */
export const PICKER_SIZE = 50;

/** Before parsing: `source` is what someone typed. */
export type QuestionDraft = z.input<typeof questionInputSchema>;

/** The questions of a passage have their own scores; the passage is worth their sum. */
export function totalScore({ content }: QuestionBody, score: number): number {
  if (content.type !== "reading" || content.questions.length === 0) return score;
  return Math.round(content.questions.reduce((sum, child) => sum + child.score * 100, 0)) / 100;
}

/** Filters come from the address bar, so a value that makes no sense is ignored. */
export const questionFiltersSchema = z.object({
  q: z.string().trim().max(200).catch(""),
  subject: z.uuid().optional().catch(undefined),
  grade: z.uuid().optional().catch(undefined),
  topic: z.uuid().optional().catch(undefined),
  type: z.enum(questionTypes).optional().catch(undefined),
  difficulty: z.enum(difficulties).optional().catch(undefined),
  status: z.enum(questionStatuses).optional().catch(undefined),
  tag: z.uuid().optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});
export type QuestionFilters = z.infer<typeof questionFiltersSchema>;

export const curriculumKinds = ["subject", "curriculum", "topic", "subtopic"] as const;
export type CurriculumKind = (typeof curriculumKinds)[number];

/** A new part of the curriculum, and what it goes under. */
export const curriculumEntrySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("subject"), name: displayNameSchema }),
  z.object({
    kind: z.literal("curriculum"),
    name: displayNameSchema,
    subjectId: z.uuid(),
    gradeId: z.uuid(),
  }),
  z.object({ kind: z.literal("topic"), name: displayNameSchema, curriculumId: z.uuid() }),
  z.object({ kind: z.literal("subtopic"), name: displayNameSchema, topicId: z.uuid() }),
]);
export type CurriculumEntry = z.infer<typeof curriculumEntrySchema>;

export type SaveQuestionResult =
  { ok: true; id: string } | { ok: false; error: string; problems?: Problem[] };
