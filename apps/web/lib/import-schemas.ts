import type { PageRegion } from "@studyflow/database/schema";
import type { Problem } from "@studyflow/question-schema";
import { z } from "zod";
import { questionDetailsSchema, type QuestionInput } from "./question-schemas";

export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;
/** The worker has the same limit. */
export const MAX_PAGES = 30;
/** For each person, because reading a document can cost money. */
export const MAX_IMPORTS_PER_DAY = 20;
export const MAX_RETRIES = 3;
/** Files of answers added later, for each person and day. */
export const MAX_ANSWER_FILES_PER_DAY = 20;
/** Times that a language model is asked to suggest answers, for each person and day. */
export const MAX_SUGGESTION_RUNS_PER_DAY = 20;
/** Times that one question is read again, for each person and day. */
export const MAX_REREADS_PER_DAY = 40;
export const MAX_REREAD_PHOTO_BYTES = 8 * 1024 * 1024;
/** Of one document, as the worker allows. */
export const MAX_FOUND_QUESTIONS = 200;
/** Lines of an answer sheet that are asked about at once. */
export const MAX_ASKED_QUESTIONS = 200;

/**
 * Whether the worker names a reason to doubt that it read a question right. Such a question is
 * approved one by one, not together with others. A medium confidence alone is no reason: rules give
 * it to every question without options. Nor is "scanned", which every question of a photo has, or an
 * answer that was dropped because the document does not state it: a person has given one since.
 */
export const isUnsure = (confidence: "high" | "medium" | "low", warnings: string[]) =>
  confidence === "low" ||
  warnings.some((warning) => warning !== "scanned" && warning !== "answerUnverified");

export type ImportStatus = "queued" | "processing" | "ready" | "failed";
export type ReviewStatus = "pending" | "approved" | "rejected";

const { subjectId, gradeId, curriculumId, topicId, subtopicId, difficulty, tags } =
  questionDetailsSchema.shape;

/** What all questions of a document have in common, until someone changes it for one of them. */
export const importDetailsSchema = z.object({
  subjectId,
  gradeId,
  curriculumId,
  topicId,
  subtopicId,
  difficulty,
  tags,
});
export type ImportDetails = z.infer<typeof importDetailsSchema>;

/** What someone decides about a document before it is read, wherever it comes from. */
const importOptions = {
  details: importDetailsSchema,
  /** Whether to make a draft exam of it. */
  createExam: z.boolean(),
  /** For that exam. Without them, what the document states is used. */
  examTitle: z.string().trim().min(1).max(200).optional(),
  durationMinutes: z.number().int().min(1).max(1440).optional(),
  /** The document is an official paper: that exam keeps exactly its questions. */
  official: z.boolean().optional(),
};
export type ImportOptions = z.infer<z.ZodObject<typeof importOptions>>;

export const fileNameSchema = z
  .string()
  .transform((name) =>
    name
      .normalize("NFC")
      .replace(/[\p{C}\s]+/gu, " ")
      .trim()
      .slice(0, 200)
      .trim(),
  )
  .pipe(z.string().min(1));

export const importRequestSchema = z.object({
  fileName: fileNameSchema,
  /** With a file of answers: it is that many bytes at the end of the body. */
  answersSize: z.number().int().min(1).max(MAX_DOCUMENT_BYTES).optional(),
  ...importOptions,
});
export type ImportRequest = z.infer<typeof importRequestSchema>;
/** Carries the above, as URI-encoded JSON, beside a body that is the file, or both files. */
export const IMPORT_HEADER = "x-import-request";

/** The body of a request to import what is behind a link. */
export const linkRequestSchema = z.object({
  // Some browsers find an address in any text, by encoding its spaces.
  url: z
    .url({ protocol: /^https?$/ })
    .max(2000)
    .regex(/^\S+$/),
  ...importOptions,
});
export type LinkRequest = z.infer<typeof linkRequestSchema>;

const linkErrors = [
  /** Not to be reached, for whatever reason. */
  "linkFailed",
  /** It exists, but not for everyone. */
  "linkClosed",
  /** It opens a page, not a file. */
  "webPage",
  /** This person has tried too many links just now. */
  "linkTooOften",
] as const;
export type LinkError = (typeof linkErrors)[number];
export const uploadErrors = [
  "type",
  "answersType",
  "size",
  "tooMany",
  "storage",
  /** A file of answers is still being read for this import. */
  "answersBusy",
  "notFound",
  /** Too many questions were read again today. */
  "rereadTooMany",
  ...linkErrors,
] as const;
export type UploadError = (typeof uploadErrors)[number];
export const uploadResponseSchema = z.union([
  z.object({ id: z.uuid() }),
  z.object({ error: z.enum(uploadErrors) }),
]);

/** Why a language model was not asked for answers. */
export type SuggestionError = "notFound" | "nothing" | "busy" | "tooMany";

/** The name of a file of answers that is added later, URI-encoded, beside a body that is the file. */
export const FILE_NAME_HEADER = "x-file-name";

export const answerChangesSchema = z
  .array(
    z.object({
      foundId: z.uuid(),
      /** The question of a reading passage, from 0. */
      part: z.number().int().min(0).max(100).nullable(),
      /** In the notation of an extracted question. Empty takes the answer away. */
      answers: z.array(z.string().max(20_000)).max(100),
      explanation: z.string().max(20_000).optional(),
    }),
  )
  .min(1)
  .max(1000);
export type AnswerChange = z.infer<typeof answerChangesSchema>[number];

const share = z.number().min(0).max(1);
/** A part of a page, large enough to hold a question. */
export const pageRegionSchema = z.object({
  x: share,
  y: share,
  width: share.min(0.02),
  height: share.min(0.01),
});

/**
 * One question that is read again, or that was missed. What was read changes nothing until its owner
 * takes it over.
 */
export type Reread = {
  id: string;
  status: ImportStatus;
  errorCode: string | null;
  createdAt: Date;
  /** The question as it would be taken over. Null until it has been read. */
  result: {
    number: string | null;
    input: QuestionInput;
    confidence: "high" | "medium" | "low";
    warnings: string[];
    problems: Problem[];
  } | null;
};
export type Rereads = { byQuestion: Record<string, Reread>; added: Reread | null };

/** Takes a photo of one question, as the request body. */
export const rereadPath = (importId: string) => `/api/v1/document-imports/${importId}/rereads`;
/** The question that the photo is of. Without it, one that was missed. */
export const FOUND_ID_HEADER = "x-found-question";

/** A question found in a document, as its owner reviews it. */
export type FoundQuestion = {
  id: string;
  /** As printed in the document. */
  number: string | null;
  pageNumber: number;
  region: PageRegion | null;
  confidence: "high" | "medium" | "low";
  warnings: string[];
  status: ReviewStatus;
  questionId: string | null;
  input: QuestionInput;
  problems: Problem[];
  /** How its question stands in the bank. Null before it is approved, or once it was deleted. */
  bank: { hasDraft: boolean; isArchived: boolean } | null;
};

export const importPagePath = (importId: string, page: number) =>
  `/api/v1/document-imports/${importId}/pages/${page}`;
/** The same picture, sent by the application itself instead of a link to storage. */
export const importPagePicturePath = (importId: string, page: number) =>
  `${importPagePath(importId, page)}/picture`;
export const importFilePath = (importId: string) => `/api/v1/document-imports/${importId}/file`;
/** Adds a file of answers, and opens the newest. */
export const answerFilePath = (importId: string) => `/api/v1/document-imports/${importId}/answers`;
export const answerSheetPath = (importId: string) => `/imports/${importId}/answers`;
