"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdult } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import {
  examInputSchema,
  MAX_EXAM_QUESTIONS,
  type ExamDraft,
  type SaveExamResult,
} from "@/lib/exam-schemas";
import type { ActionResult } from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";
import { questionFiltersSchema } from "@/lib/question-schemas";
import {
  deleteExam,
  publishExam,
  saveExam,
  setExamArchived,
  setExamOfficial,
  type ExamSaveResult,
} from "@/services/exams";
import { listPublishedQuestions, type PublishedQuestion } from "@/services/questions";

const idSchema = z.uuid();

function report(result: ExamSaveResult): SaveExamResult {
  const { exams, form } = getMessages();
  if (result === "notFound") return { ok: false, error: form.failed };
  if (result === "official") return { ok: false, error: exams.official.refused };
  if (Array.isArray(result)) return { ok: false, error: exams.problemsTitle, problems: result };
  revalidatePath("/", "layout");
  return { ok: true, id: result.id };
}

/** Creates an exam when there is no `examId`. */
export async function saveExamAction(
  examId: string | null,
  draft: ExamDraft,
): Promise<SaveExamResult> {
  const { claims } = await requireAdult();
  const id = idSchema.nullable().safeParse(examId);
  const input = examInputSchema.safeParse(draft);
  if (!id.success || !input.success) {
    return { ok: false, error: getMessages().exams.errors.other };
  }
  return report(await saveExam(getDatabase(), claims, id.data, input.data));
}

export async function publishExamAction(examId: string): Promise<SaveExamResult> {
  const { claims } = await requireAdult();
  const id = idSchema.safeParse(examId);
  return report(id.success ? await publishExam(getDatabase(), claims, id.data) : "notFound");
}

function finish(succeeded: boolean): ActionResult {
  if (!succeeded) return { ok: false, error: getMessages().form.failed };
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function archiveExamAction(
  examId: string,
  isArchived: boolean,
): Promise<ActionResult> {
  const { claims } = await requireAdult();
  const id = idSchema.safeParse(examId);
  const archived = z.boolean().safeParse(isArchived);
  return finish(
    id.success &&
      archived.success &&
      (await setExamArchived(getDatabase(), claims, id.data, archived.data)),
  );
}

export async function setExamOfficialAction(
  examId: string,
  isOfficial: boolean,
): Promise<ActionResult> {
  const { claims } = await requireAdult();
  const id = idSchema.safeParse(examId);
  const official = z.boolean().safeParse(isOfficial);
  return finish(
    id.success &&
      official.success &&
      (await setExamOfficial(getDatabase(), claims, id.data, official.data)),
  );
}

export async function deleteExamAction(examId: string): Promise<ActionResult> {
  const { claims } = await requireAdult();
  const id = idSchema.safeParse(examId);
  return finish(id.success && (await deleteExam(getDatabase(), claims, id.data)));
}

const pickerSchema = z.object({
  filters: questionFiltersSchema,
  without: z.array(idSchema).max(MAX_EXAM_QUESTIONS),
  /** How many to draw at random. Without it, the newest ones are listed. */
  draw: z.number().int().min(1).max(MAX_EXAM_QUESTIONS).optional(),
});

/** Published questions that are not in the exam yet. */
export async function findExamQuestionsAction(input: {
  filters: Record<string, string>;
  without: string[];
  draw?: number;
}): Promise<PublishedQuestion[]> {
  const { claims } = await requireAdult();
  const { filters, without, draw } = pickerSchema.parse(input);
  return listPublishedQuestions(getDatabase(), claims, filters, { without, draw });
}
