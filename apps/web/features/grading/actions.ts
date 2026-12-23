"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdult } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { gradeInputSchema, noteSchema } from "@/lib/exam-schemas";
import type { ActionResult } from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";
import { gradeByTeacher, setResultNote } from "@/services/grading";

export async function gradeAction(
  recordId: string,
  input: z.input<typeof gradeInputSchema>,
): Promise<ActionResult> {
  const { claims } = await requireAdult();
  const id = z.uuid().safeParse(recordId);
  const grade = gradeInputSchema.safeParse(input);
  if (
    !id.success ||
    !grade.success ||
    !(await gradeByTeacher(getDatabase(), claims, id.data, grade.data))
  ) {
    return { ok: false, error: getMessages().form.failed };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function noteAction(attemptId: string, text: string): Promise<ActionResult> {
  const { claims } = await requireAdult();
  const id = z.uuid().safeParse(attemptId);
  const note = noteSchema.safeParse(text);
  if (
    !id.success ||
    !note.success ||
    !(await setResultNote(getDatabase(), claims, id.data, note.data))
  ) {
    return { ok: false, error: getMessages().form.failed };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}
