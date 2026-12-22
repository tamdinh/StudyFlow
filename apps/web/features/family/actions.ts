"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdult, requireUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import type { ActionResult } from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";
import { removeParent, removeStudentFromFamily } from "@/services/families";

const failed = (): ActionResult => ({ ok: false, error: getMessages().form.failed });
const idsSchema = z.array(z.uuid());

export async function removeParentAction(familyId: string, userId: string): Promise<ActionResult> {
  const { claims } = await requireAdult();
  if (!idsSchema.safeParse([familyId, userId]).success) return failed();
  if (!(await removeParent(getDatabase(), claims, familyId, userId))) return failed();
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function removeStudentAction(studentId: string): Promise<ActionResult> {
  const { claims } = await requireUser();
  if (!idsSchema.safeParse([studentId]).success) return failed();
  if (!(await removeStudentFromFamily(getDatabase(), claims, studentId))) return failed();
  revalidatePath("/", "layout");
  return { ok: true };
}
