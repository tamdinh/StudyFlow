"use server";

import type { PageRegion } from "@studyflow/database/schema";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdult } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { MAX_EXAM_QUESTIONS } from "@/lib/exam-schemas";
import type { ActionResult } from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";
import { answerChangesSchema, pageRegionSchema, type AnswerChange } from "@/lib/import-schemas";
import {
  questionInputSchema,
  type QuestionDraft,
  type SaveQuestionResult,
} from "@/lib/question-schemas";
import { getStorage } from "@/services/files/storage";
import {
  approveFoundQuestion,
  approveFoundQuestions,
  changeFoundPicture,
  deleteImport,
  retryImport,
  saveFoundQuestion,
  setRejected,
} from "@/services/imports";
import { saveAnswers, type SaveAnswersResult } from "@/services/imports/answers";
import { applyReread, discardReread, requestReread } from "@/services/imports/rereads";
import { requestSuggestions } from "@/services/imports/suggestions";

const idSchema = z.uuid();

function finish(succeeded: boolean): ActionResult {
  if (!succeeded) return { ok: false, error: getMessages().form.failed };
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function saveFoundQuestionAction(
  foundId: string,
  draft: QuestionDraft,
): Promise<SaveQuestionResult> {
  const { claims } = await requireAdult();
  const { form, questions } = getMessages();
  const id = idSchema.safeParse(foundId);
  const input = questionInputSchema.safeParse(draft);
  if (!id.success || !input.success) return { ok: false, error: questions.invalid };
  if (!(await saveFoundQuestion(getDatabase(), claims, id.data, input.data))) {
    return { ok: false, error: form.failed };
  }
  revalidatePath("/", "layout");
  return { ok: true, id: id.data };
}

/** The id in the answer is that of the new question in the question bank. */
export async function approveFoundQuestionAction(foundId: string): Promise<SaveQuestionResult> {
  const { claims } = await requireAdult();
  const { form, questions } = getMessages();
  const id = idSchema.safeParse(foundId);
  const result = id.success ? await approveFoundQuestion(getDatabase(), claims, id.data) : null;
  if (!result) return { ok: false, error: form.failed };
  if ("problems" in result) {
    return { ok: false, error: questions.problemsTitle, problems: result.problems };
  }
  revalidatePath("/", "layout");
  return { ok: true, id: result.questionId };
}

/** All at once: those that the user saw as complete. */
export async function approveFoundQuestionsAction(
  importId: string,
  foundIds: string[],
): Promise<ActionResult> {
  const { claims } = await requireAdult();
  const id = idSchema.safeParse(importId);
  const ids = z.array(idSchema).min(1).max(MAX_EXAM_QUESTIONS).safeParse(foundIds);
  return finish(
    id.success &&
      ids.success &&
      (await approveFoundQuestions(getDatabase(), claims, id.data, ids.data)) > 0,
  );
}

export async function changeFoundPictureAction(
  foundId: string,
  assetId: string | null,
  width?: number,
): Promise<ActionResult> {
  const { claims } = await requireAdult();
  const id = idSchema.safeParse(foundId);
  const asset = idSchema.nullable().safeParse(assetId);
  const size = z.number().int().min(10).max(100).optional().safeParse(width);
  return finish(
    id.success &&
      asset.success &&
      size.success &&
      (await changeFoundPicture(getDatabase(), claims, id.data, asset.data, size.data)),
  );
}

export async function setRejectedAction(
  foundId: string,
  isRejected: boolean,
): Promise<ActionResult> {
  const { claims } = await requireAdult();
  const id = idSchema.safeParse(foundId);
  return finish(
    id.success && (await setRejected(getDatabase(), claims, id.data, isRejected === true)),
  );
}

export async function retryImportAction(importId: string): Promise<ActionResult> {
  const { claims } = await requireAdult();
  const id = idSchema.safeParse(importId);
  return finish(id.success && (await retryImport(getDatabase(), claims, id.data)));
}

export async function deleteImportAction(importId: string): Promise<ActionResult> {
  const { claims } = await requireAdult();
  const id = idSchema.safeParse(importId);
  return finish(id.success && (await deleteImport(getDatabase(), getStorage(), claims, id.data)));
}

/** What the owner set on the answer sheet. */
export async function saveAnswersAction(
  importId: string,
  changes: AnswerChange[],
): Promise<({ ok: true } & SaveAnswersResult) | { ok: false; error: string }> {
  const { claims } = await requireAdult();
  const id = idSchema.safeParse(importId);
  const input = answerChangesSchema.safeParse(changes);
  if (!id.success || !input.success) return { ok: false, error: getMessages().form.failed };
  const result = await saveAnswers(getDatabase(), claims, id.data, input.data);
  revalidatePath("/", "layout");
  return { ok: true, ...result };
}

/** Asks a language model about the questions that have no answer. */
export async function requestSuggestionsAction(
  importId: string,
  subjectId: string,
): Promise<ActionResult> {
  const { claims } = await requireAdult();
  const { form, imports } = getMessages();
  const id = idSchema.safeParse(importId);
  const subject = idSchema.safeParse(subjectId);
  if (!id.success || !subject.success) return { ok: false, error: form.failed };
  const result = await requestSuggestions(getDatabase(), claims, id.data, subject.data);
  revalidatePath("/", "layout");
  return "error" in result
    ? { ok: false, error: imports.sheet.ai.refusals[result.error] }
    : { ok: true };
}

/** Has one question read again from a part of a page, or with `foundId` null one that was missed. */
export async function requestRereadAction(
  importId: string,
  foundId: string | null,
  page: number,
  region: PageRegion,
): Promise<ActionResult> {
  const { claims } = await requireAdult();
  const { form, imports } = getMessages();
  const id = idSchema.safeParse(importId);
  const found = idSchema.nullable().safeParse(foundId);
  const number = z.number().int().positive().safeParse(page);
  const area = pageRegionSchema.safeParse(region);
  if (!id.success || !found.success || !number.success || !area.success) {
    return { ok: false, error: form.failed };
  }
  const result = await requestReread(getDatabase(), getStorage(), claims, id.data, found.data, {
    page: number.data,
    region: area.data,
  });
  revalidatePath("/", "layout");
  return "error" in result
    ? { ok: false, error: imports.uploadErrors[result.error] }
    : { ok: true };
}

/** Puts what was read in the question's place. The id in the answer is that of the question. */
export async function applyRereadAction(
  rereadId: string,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const { claims } = await requireAdult();
  const id = idSchema.safeParse(rereadId);
  const result = id.success
    ? await applyReread(getDatabase(), getStorage(), claims, id.data)
    : null;
  if (!result) return { ok: false, error: getMessages().form.failed };
  revalidatePath("/", "layout");
  return { ok: true, id: result.foundId };
}

export async function discardRereadAction(rereadId: string): Promise<ActionResult> {
  const { claims } = await requireAdult();
  const id = idSchema.safeParse(rereadId);
  return finish(id.success && (await discardReread(getDatabase(), getStorage(), claims, id.data)));
}
