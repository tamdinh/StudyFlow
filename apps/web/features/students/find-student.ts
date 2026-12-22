import "server-only";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { notFound } from "next/navigation";
import { z } from "zod";
import { getDatabase } from "@/lib/db";
import { getStudent, type Student } from "@/services/students";

/** The student in a page's address. Gives the same 404 whether they do not exist or are hidden. */
export async function findStudent(claims: UserClaims, studentId: string): Promise<Student> {
  const id = z.uuid().safeParse(studentId);
  const student = id.success && (await getStudent(getDatabase(), claims, id.data));
  return student || notFound();
}
