"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdult } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import type { ActionResult } from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";
import { enterStudentMode } from "@/services/student-mode";

/** There is no action to go back: the parent logs in again. */
export async function handOverAction(studentId: string): Promise<ActionResult> {
  const { claims } = await requireAdult();
  const id = z.uuid().safeParse(studentId);
  if (!id.success || !(await enterStudentMode(getDatabase(), claims, id.data))) {
    return { ok: false, error: getMessages().form.failed };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}
