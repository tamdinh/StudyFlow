"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireLogin } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import type { ActionResult } from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";
import { startAttempt } from "@/services/attempts";
import { enterStudentMode } from "@/services/student-mode";
import { getOwnStudent } from "@/services/students";

const idSchema = z.object({ studentId: z.uuid(), assignmentId: z.uuid() });

/**
 * Starts an attempt, or goes on with the one in progress. On a parent's login this first hands the
 * login to the child, because from here on the parent's pages would give the answers away.
 */
export async function startAttemptAction(
  studentId: string,
  assignmentId: string,
): Promise<ActionResult> {
  const { claims, studentMode } = await requireLogin();
  const { refused } = getMessages().attempt;
  const ids = idSchema.safeParse({ studentId, assignmentId });
  if (!ids.success) return { ok: false, error: refused.notFound };
  const db = getDatabase();
  if (!studentMode) {
    const own = await getOwnStudent(db, claims);
    if (
      own?.id !== ids.data.studentId &&
      !(await enterStudentMode(db, claims, ids.data.studentId))
    ) {
      return { ok: false, error: refused.notFound };
    }
  }
  const result = await startAttempt(db, claims, ids.data.assignmentId);
  if ("refused" in result) return { ok: false, error: refused[result.refused] };
  redirect(`/learn/${ids.data.studentId}/attempts/${result.attemptId}`);
}
