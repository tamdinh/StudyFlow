"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdult } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { assignmentInputSchema } from "@/lib/exam-schemas";
import type { ActionResult } from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";
import { assignExam, releaseResults, withdrawAssignment } from "@/services/assignments";
import { publishExam } from "@/services/exams";

const idSchema = z.uuid();
const failed = (error = getMessages().form.failed): ActionResult => ({ ok: false, error });
function done(): ActionResult {
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function assignExamAction(
  examId: string,
  input: z.input<typeof assignmentInputSchema>,
): Promise<ActionResult> {
  const { claims } = await requireAdult();
  const id = idSchema.safeParse(examId);
  const assignment = assignmentInputSchema.safeParse(input);
  if (!id.success || !assignment.success) return failed();
  const result = await assignExam(getDatabase(), claims, id.data, assignment.data);
  if (result === "notPublished") return failed(getMessages().assignments.publishFirst);
  return result === "assigned" ? done() : failed();
}

/** From the list of exams: to one child, without a deadline. A draft is published first. */
export async function giveExamAction(examId: string, studentId: string): Promise<ActionResult> {
  const { claims } = await requireAdult();
  const id = idSchema.safeParse(examId);
  const student = idSchema.safeParse(studentId);
  if (!id.success || !student.success) return failed();
  const db = getDatabase();
  const published = await publishExam(db, claims, id.data);
  if (published === "notFound") return failed();
  if (Array.isArray(published)) return failed(getMessages().exams.library.incomplete);
  const result = await assignExam(db, claims, id.data, {
    studentIds: [student.data],
    dueAt: null,
    maxAttempts: null,
  });
  return result === "assigned" ? done() : failed();
}

export async function withdrawAssignmentAction(assignmentId: string): Promise<ActionResult> {
  const { claims } = await requireAdult();
  const id = idSchema.safeParse(assignmentId);
  if (!id.success) return failed();
  const result = await withdrawAssignment(getDatabase(), claims, id.data);
  if (result === "started") return failed(getMessages().assignments.started);
  return result === "withdrawn" ? done() : failed();
}

export async function releaseResultsAction(examId: string): Promise<ActionResult> {
  const { claims } = await requireAdult();
  const id = idSchema.safeParse(examId);
  if (!id.success) return failed();
  await releaseResults(getDatabase(), claims, id.data);
  return done();
}
