"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdult } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { studentSchema, type ActionResult, type StudentInput } from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";
import { createFamilyStudent, deleteStudent, updateStudent } from "@/services/students";

const failed = (): ActionResult => ({ ok: false, error: getMessages().form.failed });

/** The database refuses a family that the user does not belong to. */
export async function createStudentAction(
  familyId: string | undefined,
  input: StudentInput,
): Promise<ActionResult> {
  const { claims } = await requireAdult();
  const student = studentSchema.safeParse(input);
  const family = z.uuid().optional().safeParse(familyId);
  if (!student.success || !family.success) return failed();
  await createFamilyStudent(
    getDatabase(),
    claims,
    student.data,
    getMessages().students.familyName,
    family.data,
  );
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function updateStudentAction(
  studentId: string,
  input: StudentInput,
): Promise<ActionResult> {
  const { claims } = await requireAdult();
  const id = z.uuid().safeParse(studentId);
  const student = studentSchema.safeParse(input);
  if (!id.success || !student.success) return failed();
  if (!(await updateStudent(getDatabase(), claims, id.data, student.data))) return failed();
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteStudentAction(studentId: string): Promise<ActionResult> {
  const { claims } = await requireAdult();
  const id = z.uuid().safeParse(studentId);
  if (!id.success || !(await deleteStudent(getDatabase(), claims, id.data))) return failed();
  revalidatePath("/", "layout");
  return { ok: true };
}
