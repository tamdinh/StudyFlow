import "server-only";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { notFound } from "next/navigation";
import { z } from "zod";
import { getDatabase } from "@/lib/db";
import { getQuestion, type Question } from "@/services/questions";

/** The question in a page's address. The same 404 whether it does not exist or is someone else's. */
export async function findQuestion(
  claims: UserClaims,
  questionId: string,
  version?: number,
): Promise<Question> {
  const id = z.uuid().safeParse(questionId);
  const question = id.success && (await getQuestion(getDatabase(), claims, id.data, version));
  return question || notFound();
}
