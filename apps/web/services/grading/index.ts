import "server-only";
import {
  withOwnerRights,
  withUserContext,
  type Database,
  type UserTransaction,
} from "@studyflow/database";
import {
  examAnswers,
  examAttemptQuestions,
  examAttempts,
  examResults,
  gradingRecords,
} from "@studyflow/database/schema";
import { hasPassed } from "@studyflow/exam-engine";
import { gradeAnswer, outcomeOf, sumScores } from "@studyflow/scoring-engine";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { and, eq, sql } from "drizzle-orm";
import type { GradeInput } from "@/lib/exam-schemas";

type Attempt = typeof examAttempts.$inferSelect;

/** What the grades of an attempt add up to. There is no score while an answer waits for a person. */
function summarize(
  { maxScore, settings }: Pick<Attempt, "maxScore" | "settings">,
  grades: { score: number | null }[],
) {
  const pendingCount = grades.filter(({ score }) => score === null).length;
  const score = pendingCount > 0 ? null : sumScores(grades.map((grade) => grade.score!));
  const passed = score === null ? null : hasPassed(score, maxScore, settings.passingPercent);
  return { pendingCount, score, maxScore, passed };
}

/**
 * Ends an attempt and grades what can be graded. The caller has locked the attempt and knows that it
 * is still in progress, all in one transaction with the owner's rights.
 */
export async function finishAttempt(tx: UserTransaction, attempt: Attempt, now: Date) {
  const rows = await tx
    .select({
      id: examAttemptQuestions.id,
      content: examAttemptQuestions.content,
      answerKey: examAttemptQuestions.answerKey,
      maxScore: examAttemptQuestions.maxScore,
      answer: examAnswers.answer,
    })
    .from(examAttemptQuestions)
    .leftJoin(examAnswers, eq(examAnswers.attemptQuestionId, examAttemptQuestions.id))
    .where(eq(examAttemptQuestions.attemptId, attempt.id));
  const grades = rows.flatMap(({ id, content, answerKey, answer, maxScore }) =>
    gradeAnswer(content, answerKey, answer, maxScore).map((grade) => ({
      ...grade,
      attemptId: attempt.id,
      attemptQuestionId: id,
      method: "automatic" as const,
    })),
  );
  if (grades.length > 0) await tx.insert(gradingRecords).values(grades);
  await tx.insert(examResults).values({ attemptId: attempt.id, ...summarize(attempt, grades) });
  const { deadlineAt } = attempt;
  await tx
    .update(examAttempts)
    .set({
      status: "submitted",
      submittedAt: deadlineAt && deadlineAt < now ? deadlineAt : now,
      resultsReleasedAt: attempt.releaseOnSubmit ? now : null,
    })
    .where(eq(examAttempts.id, attempt.id));
}

/**
 * Gives an answer a score, or corrects the automatic one. Only the author of the exam can. The score
 * cannot be more than the answer is worth.
 */
export async function gradeByTeacher(
  db: Database,
  claims: UserClaims,
  recordId: string,
  { score, comment }: GradeInput,
): Promise<boolean> {
  const [allowed] = await withUserContext(db, claims, (tx) =>
    tx
      .select({ attemptId: gradingRecords.attemptId })
      .from(gradingRecords)
      .where(
        and(
          eq(gradingRecords.id, recordId),
          sql`${gradingRecords.attemptId} in (select app_private.graded_attempt_ids())`,
        ),
      ),
  );
  if (!allowed) return false;
  const { attemptId } = allowed;
  return withOwnerRights(db, claims, async (tx) => {
    // The lock makes two grades at the same moment add up.
    const [attempt] = await tx
      .select()
      .from(examAttempts)
      .where(eq(examAttempts.id, attemptId))
      .for("update");
    const [record] = await tx
      .select({ maxScore: gradingRecords.maxScore })
      .from(gradingRecords)
      .where(eq(gradingRecords.id, recordId));
    if (!attempt || !record || score > record.maxScore) return false;
    await tx
      .update(gradingRecords)
      .set({
        score,
        comment,
        outcome: outcomeOf(score, record.maxScore),
        method: "teacher",
        graderId: claims.sub,
      })
      .where(eq(gradingRecords.id, recordId));
    const grades = await tx
      .select({ score: gradingRecords.score })
      .from(gradingRecords)
      .where(eq(gradingRecords.attemptId, attemptId));
    await tx
      .update(examResults)
      .set(summarize(attempt, grades))
      .where(eq(examResults.attemptId, attemptId));
    return true;
  });
}

/** Writes, changes or takes away the author's words about an attempt. False when not theirs to write. */
export async function setResultNote(
  db: Database,
  claims: UserClaims,
  attemptId: string,
  note: string | null,
): Promise<boolean> {
  const [allowed] = await withUserContext(db, claims, (tx) =>
    tx
      .select({ id: examAttempts.id })
      .from(examAttempts)
      .where(
        and(
          eq(examAttempts.id, attemptId),
          sql`${examAttempts.id} in (select app_private.graded_attempt_ids())`,
        ),
      ),
  );
  if (!allowed) return false;
  const written = await withOwnerRights(db, claims, (tx) =>
    tx
      .update(examResults)
      .set({ note })
      .where(eq(examResults.attemptId, attemptId))
      .returning({ id: examResults.id }),
  );
  return written.length > 0;
}
