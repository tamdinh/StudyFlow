"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdult } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import type { ActionResult } from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";
import {
  questionInputSchema,
  type QuestionDraft,
  MAX_ROWS,
  type SaveQuestionResult,
} from "@/lib/question-schemas";
import {
  changeStatus,
  createQuestion,
  createQuestions,
  deleteQuestion,
  discardDraft,
  duplicateQuestion,
  publishQuestion,
  updateQuestion,
  type StatusChange,
} from "@/services/questions";

const idSchema = z.uuid();

function finish(succeeded: boolean): ActionResult {
  if (!succeeded) return { ok: false, error: getMessages().form.failed };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Creates a question when there is no `questionId`. */
export async function saveQuestionAction(
  questionId: string | null,
  draft: QuestionDraft,
): Promise<SaveQuestionResult> {
  const { claims } = await requireAdult();
  const { form, questions } = getMessages();
  const known = idSchema.nullable().safeParse(questionId);
  const input = questionInputSchema.safeParse(draft);
  if (!known.success || !input.success) return { ok: false, error: questions.invalid };
  const db = getDatabase();
  let id = known.data;
  if (id === null) id = await createQuestion(db, claims, input.data);
  else if (!(await updateQuestion(db, claims, id, input.data))) id = null;
  if (id === null) return { ok: false, error: form.failed };
  revalidatePath("/", "layout");
  return { ok: true, id };
}

const importSchema = z.array(questionInputSchema).min(1).max(MAX_ROWS);

/** Saves questions from a spreadsheet as drafts: all of them, or none. */
export async function importQuestionsAction(drafts: QuestionDraft[]): Promise<ActionResult> {
  const { claims } = await requireAdult();
  const inputs = importSchema.safeParse(drafts);
  return finish(
    inputs.success && (await createQuestions(getDatabase(), claims, inputs.data)) !== null,
  );
}

export async function publishQuestionAction(questionId: string): Promise<SaveQuestionResult> {
  const { claims } = await requireAdult();
  const { form, questions } = getMessages();
  const id = idSchema.safeParse(questionId);
  if (!id.success) return { ok: false, error: form.failed };
  const result = await publishQuestion(getDatabase(), claims, id.data);
  if (result === "notFound") return { ok: false, error: form.failed };
  if (result !== "published") {
    return { ok: false, error: questions.problemsTitle, problems: result };
  }
  revalidatePath("/", "layout");
  return { ok: true, id: id.data };
}

const statusChangeSchema = z.enum(["requestReview", "backToDraft", "archive", "restore"]);

export async function changeStatusAction(
  questionId: string,
  change: StatusChange,
): Promise<ActionResult> {
  const { claims } = await requireAdult();
  const id = idSchema.safeParse(questionId);
  const known = statusChangeSchema.safeParse(change);
  if (!id.success || !known.success) return finish(false);
  return finish(await changeStatus(getDatabase(), claims, id.data, known.data));
}

export async function discardDraftAction(questionId: string): Promise<ActionResult> {
  const { claims } = await requireAdult();
  const id = idSchema.safeParse(questionId);
  return finish(id.success && (await discardDraft(getDatabase(), claims, id.data)));
}

export async function deleteQuestionAction(questionId: string): Promise<ActionResult> {
  const { claims } = await requireAdult();
  const id = idSchema.safeParse(questionId);
  return finish(id.success && (await deleteQuestion(getDatabase(), claims, id.data)));
}

export async function duplicateQuestionAction(questionId: string): Promise<SaveQuestionResult> {
  const { claims } = await requireAdult();
  const id = idSchema.safeParse(questionId);
  const copy = id.success ? await duplicateQuestion(getDatabase(), claims, id.data) : null;
  if (copy === null) return { ok: false, error: getMessages().form.failed };
  revalidatePath("/", "layout");
  return { ok: true, id: copy };
}
