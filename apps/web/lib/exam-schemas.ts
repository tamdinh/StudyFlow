import { examModes, type ExamProblem } from "@studyflow/exam-engine";
import { scoreSchema, studentAnswerSchema } from "@studyflow/question-schema";
import { z } from "zod";

export const examStatuses = ["draft", "published", "archived"] as const;
export type ExamStatus = (typeof examStatuses)[number];
export const resultReleases = ["immediate", "manual"] as const;
export type ResultRelease = (typeof resultReleases)[number];

export const MAX_SECTIONS = 20;
export const MAX_EXAM_QUESTIONS = 200;
export const MAX_ATTEMPTS = 100;

const wholeNumber = (max: number) => z.number().int().min(1).max(max).nullable();
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((text) => text || null);

const attemptLimit = wholeNumber(MAX_ATTEMPTS);

export const examDetailsSchema = z.object({
  title: z
    .string()
    .transform((title) => title.replace(/\s+/g, " ").trim())
    .pipe(z.string().min(1).max(200)),
  description: optionalText(5000),
  subjectId: z.uuid(),
  gradeId: z.uuid(),
  mode: z.enum(examModes),
  durationMinutes: wholeNumber(1440),
  passingPercent: wholeNumber(100),
  startsAt: z.date().nullable(),
  endsAt: z.date().nullable(),
  maxAttempts: attemptLimit,
  shuffleQuestions: z.boolean(),
  shuffleOptions: z.boolean(),
  resultRelease: z.enum(resultReleases),
  allowReview: z.boolean(),
});
export type ExamDetails = z.infer<typeof examDetailsSchema>;

export const examInputSchema = z
  .object({
    details: examDetailsSchema,
    sections: z
      .array(
        z.object({
          title: optionalText(200),
          questions: z.array(z.object({ questionId: z.uuid(), points: scoreSchema.nullable() })),
        }),
      )
      .max(MAX_SECTIONS),
  })
  .refine(({ sections }) => {
    const ids = sections.flatMap(({ questions }) => questions.map(({ questionId }) => questionId));
    return ids.length <= MAX_EXAM_QUESTIONS && new Set(ids).size === ids.length;
  });
export type ExamInput = z.infer<typeof examInputSchema>;
/** Before parsing. */
export type ExamDraft = z.input<typeof examInputSchema>;

export const assignmentInputSchema = z.object({
  studentIds: z
    .array(z.uuid())
    .min(1)
    .max(200)
    .transform((ids) => [...new Set(ids)]),
  dueAt: z.date().nullable(),
  maxAttempts: attemptLimit,
});
export type AssignmentInput = z.infer<typeof assignmentInputSchema>;

export const gradeInputSchema = z.object({
  score: z.number().min(0).multipleOf(0.01),
  comment: optionalText(2000),
});
export type GradeInput = z.infer<typeof gradeInputSchema>;

export const MAX_NOTE_LENGTH = 1000;
/** A parent's words about a whole attempt. Empty takes them away. */
export const noteSchema = optionalText(MAX_NOTE_LENGTH);

export type SaveExamResult =
  { ok: true; id: string } | { ok: false; error: string; problems?: ExamProblem[] };

/* The contract of /api/v1/exam-attempts, which the exam page calls. */

export const answerSaveSchema = z.object({
  questionId: z.uuid(),
  answer: studentAnswerSchema.nullable(),
  markedForReview: z.boolean(),
  /** Goes up with every change to this question. Sending the same one again changes nothing. */
  sequence: z.number().int().min(1).max(1_000_000_000),
});
export type AnswerSave = z.infer<typeof answerSaveSchema>;

export const saveRequestSchema = z.object({
  answers: z.array(answerSaveSchema).max(MAX_EXAM_QUESTIONS),
});

export const saveResponseSchema = z.object({
  /** `conflict`: another tab or device has saved something newer. `closed`: it is submitted. */
  status: z.enum(["saved", "conflict", "closed"]),
  /** Milliseconds, so that the page can correct its clock. */
  now: z.number(),
});
export type SaveResponse = z.infer<typeof saveResponseSchema>;

export const submitResponseSchema = z.object({ status: z.enum(["submitted", "conflict"]) });
export type SubmitResponse = z.infer<typeof submitResponseSchema>;
