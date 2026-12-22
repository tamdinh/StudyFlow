import "server-only";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { requireLogin, studentModePath, type CurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { getStudent, type Student } from "@/services/students";

/** The student in a page's address. Gives the same 404 whether they do not exist or are hidden. */
export async function findStudent(claims: UserClaims, studentId: string): Promise<Student> {
  const id = z.uuid().safeParse(studentId);
  const student = id.success && (await getStudent(getDatabase(), claims, id.data));
  return student || notFound();
}

export type Learner = CurrentUser & {
  student: Student;
  /** False for a parent who is only looking: the student has to use the page themselves. */
  isTheStudent: boolean;
};

/**
 * For the pages under `/learn/<student>`: the student with their own login, a child on a parent's
 * login, or a parent. A child who was handed the login sees their own pages, not a sibling's.
 */
export async function requireLearner(studentId: string): Promise<Learner> {
  const user = await requireLogin();
  const { studentMode } = user;
  if (studentMode && studentMode.studentId !== studentId) redirect(studentModePath(studentMode));
  const student = await findStudent(user.claims, studentId);
  return { ...user, student, isTheStudent: !!studentMode || student.userId === user.claims.sub };
}
