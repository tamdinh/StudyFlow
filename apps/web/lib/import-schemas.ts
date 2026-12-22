import type { PageRegion } from "@studyflow/database/schema";
import type { Problem } from "@studyflow/question-schema";
import { z } from "zod";
import { questionDetailsSchema, type QuestionInput } from "./question-schemas";

export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;
/** For each person, because reading a document can cost money. */
/** The worker has the same limit. */
export const MAX_PAGES = 30;
export const MAX_IMPORTS_PER_DAY = 20;
export const MAX_RETRIES = 3;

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

export const importRequestSchema = z.object({
  fileName: z
    .string()
    .transform((name) =>
      name
        .normalize("NFC")
        .replace(/[\p{C}\s]+/gu, " ")
        .trim()
        .slice(0, 200)
        .trim(),
    )
    .pipe(z.string().min(1)),
  details: importDetailsSchema,
});
export type ImportRequest = z.infer<typeof importRequestSchema>;
/** Carries the above, as URI-encoded JSON, beside a body that is the file itself. */
export const IMPORT_HEADER = "x-import-request";

export const uploadErrors = ["type", "size", "tooMany", "storage"] as const;
export type UploadError = (typeof uploadErrors)[number];
export const uploadResponseSchema = z.union([
  z.object({ id: z.uuid() }),
  z.object({ error: z.enum(uploadErrors) }),
]);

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
};

export const importPagePath = (importId: string, page: number) =>
  `/api/v1/document-imports/${importId}/pages/${page}`;
export const importFilePath = (importId: string) => `/api/v1/document-imports/${importId}/file`;
