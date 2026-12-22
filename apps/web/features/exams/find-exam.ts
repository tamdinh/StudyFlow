import "server-only";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { notFound } from "next/navigation";
import { z } from "zod";
import { getDatabase } from "@/lib/db";
import { getExam, type Exam } from "@/services/exams";

/** The exam in a page's address. The same 404 whether it does not exist or is someone else's. */
export async function findExam(claims: UserClaims, examId: string): Promise<Exam> {
  const id = z.uuid().safeParse(examId);
  const exam = id.success && (await getExam(getDatabase(), claims, id.data));
  return exam || notFound();
}
