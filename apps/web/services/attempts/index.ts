import "server-only";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  withOwnerRights,
  withUserContext,
  type Database,
  type UserTransaction,
} from "@studyflow/database";
import {
  examAnswers,
  examAssignments,
  examAttemptQuestions,
  examAttempts,
  examResults,
  exams,
  gradingRecords,
  studentProfiles,
  type AttemptSettings,
} from "@studyflow/database/schema";
import {
  arrangeQuestions,
  attemptDeadline,
  availability,
  closingTime,
  GRACE_MS,
  isOver,
  type Availability,
} from "@studyflow/exam-engine";
import {
  answerFits,
  contentImageIds,
  questionImageIds,
  type AnswerKey,
  type QuestionContent,
  type StudentAnswer,
} from "@studyflow/question-schema";
import { sumScores, type Outcome } from "@studyflow/scoring-engine";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { and, asc, count, eq, inArray, lt, sql, type SQL } from "drizzle-orm";
import type { AnswerSave } from "@/lib/exam-schemas";
import { pointsOf, readSections } from "@/services/exams";
import { finishAttempt } from "@/services/grading";
import { isTheStudent } from "@/services/student-mode";

async function lockAttempt(tx: UserTransaction, id: string) {
  const [attempt] = await tx
    .select()
    .from(examAttempts)
    .where(eq(examAttempts.id, id))
    .for("update");
  return attempt ?? null;
}

/**
 * Submits what was saved in attempts whose time is over, for a student who closed the page and never
 * came back. Nothing runs in the background: every list and page calls this before it reads.
 */
export async function closeExpiredAttempts(
  db: Database,
  claims: UserClaims,
  which: SQL,
  now = new Date(),
): Promise<void> {
  const expired = await db
    .select({ id: examAttempts.id })
    .from(examAttempts)
    .where(
      and(
        which,
        eq(examAttempts.status, "in_progress"),
        lt(examAttempts.deadlineAt, new Date(now.getTime() - GRACE_MS)),
      ),
    );
  for (const { id } of expired) {
    await withOwnerRights(db, claims, async (tx) => {
      const attempt = await lockAttempt(tx, id);
      if (attempt?.status === "in_progress") await finishAttempt(tx, attempt, now);
    });
  }
}

export type StartResult =
  { attemptId: string } | { refused: Exclude<Availability, "open"> | "notFound" };

/**
 * Starts an attempt, with its own copy of the questions as they are now. If one is in progress, that
 * one goes on: starting twice, or on two devices, gives the same attempt.
 */
export async function startAttempt(
  db: Database,
  claims: UserClaims,
  assignmentId: string,
  now = new Date(),
): Promise<StartResult> {
  const allowed = await withUserContext(db, claims, async (tx) => {
    const [assignment] = await tx
      .select({ studentId: examAssignments.studentId })
      .from(examAssignments)
      .where(eq(examAssignments.id, assignmentId));
    return !!assignment && (await isTheStudent(tx, claims, assignment.studentId));
  });
  if (!allowed) return { refused: "notFound" };
  await closeExpiredAttempts(db, claims, eq(examAttempts.assignmentId, assignmentId), now);

  return withOwnerRights(db, claims, async (tx) => {
    // The lock makes a second start wait, and then find the attempt of the first.
    const [assignment] = await tx
      .select()
      .from(examAssignments)
      .where(eq(examAssignments.id, assignmentId))
      .for("update");
    if (!assignment) return { refused: "notFound" };
    const { examId, studentId } = assignment;
    const [current] = await tx
      .select({ id: examAttempts.id })
      .from(examAttempts)
      .where(
        and(eq(examAttempts.assignmentId, assignmentId), eq(examAttempts.status, "in_progress")),
      );
    if (current) return { attemptId: current.id };

    // Shared, so that an author who is saving the exam finishes first.
    const [exam] = await tx.select().from(exams).where(eq(exams.id, examId)).for("share");
    const [counted] = await tx
      .select({ total: count() })
      .from(examAttempts)
      .where(eq(examAttempts.assignmentId, assignmentId));
    if (!exam || exam.status !== "published") return { refused: "closed" };
    const attemptCount = counted?.total ?? 0;
    const closesAt = closingTime(exam, assignment);
    const state = availability(
      {
        startsAt: exam.startsAt,
        closesAt,
        maxAttempts: assignment.maxAttempts ?? exam.maxAttempts,
        attemptCount,
      },
      now,
    );
    if (state !== "open") return { refused: state };

    const sections = await readSections(tx, examId);
    const arranged = arrangeQuestions(
      sections.map(({ title, questions }) => ({
        questions: questions.map((question) => ({
          questionId: question.id,
          questionVersion: question.version,
          sectionTitle: title,
          maxScore: pointsOf(question),
          content: question.body.content,
          answerKey: question.body.answerKey,
        })),
      })),
      exam,
    );
    if (arranged.length === 0) return { refused: "closed" };
    const attemptId = randomUUID();
    await tx.insert(examAttempts).values({
      id: attemptId,
      examId,
      assignmentId,
      studentId,
      number: attemptCount + 1,
      settings: {
        title: exam.title,
        description: exam.description,
        mode: exam.mode,
        passingPercent: exam.passingPercent,
        allowReview: exam.allowReview,
      },
      maxScore: sumScores(arranged.map((question) => question.maxScore)),
      startedAt: now,
      deadlineAt: attemptDeadline(now, exam.durationMinutes, closesAt),
      releaseOnSubmit: exam.resultRelease === "immediate",
      saveWindowStartedAt: now,
    });
    await tx.insert(examAttemptQuestions).values(
      arranged.map((question, position) => {
        const inContent = contentImageIds(question.content);
        const all = questionImageIds(question);
        return {
          ...question,
          attemptId,
          position,
          contentImageIds: inContent,
          answerImageIds: all.filter((id) => !inContent.includes(id)),
        };
      }),
    );
    return { attemptId };
  });
}

export type AttemptQuestion = {
  id: string;
  sectionTitle: string | null;
  maxScore: number;
  content: QuestionContent;
  answer: StudentAnswer | null;
  markedForReview: boolean;
  sequence: number;
};
export type OpenAttempt = {
  id: string;
  assignmentId: string;
  settings: AttemptSettings;
  deadlineAt: Date | null;
  questions: AttemptQuestion[];
};

/** An attempt to go on with, never with answer keys. Null unless the student may work on it now. */
export async function getOpenAttempt(
  db: Database,
  claims: UserClaims,
  id: string,
  now = new Date(),
): Promise<OpenAttempt | null> {
  if (!(await isAllowedToAnswer(db, claims, id))) return null;
  await closeExpiredAttempts(db, claims, eq(examAttempts.id, id), now);
  return withUserContext(db, claims, async (tx) => {
    const [attempt] = await tx
      .select({
        id: examAttempts.id,
        assignmentId: examAttempts.assignmentId,
        settings: examAttempts.settings,
        deadlineAt: examAttempts.deadlineAt,
      })
      .from(examAttempts)
      .where(and(eq(examAttempts.id, id), eq(examAttempts.status, "in_progress")));
    if (!attempt) return null;
    const rows = await tx
      .select({
        id: examAttemptQuestions.id,
        sectionTitle: examAttemptQuestions.sectionTitle,
        maxScore: examAttemptQuestions.maxScore,
        content: examAttemptQuestions.content,
        answer: examAnswers.answer,
        markedForReview: examAnswers.markedForReview,
        sequence: examAnswers.sequence,
      })
      .from(examAttemptQuestions)
      .leftJoin(examAnswers, eq(examAnswers.attemptQuestionId, examAttemptQuestions.id))
      .where(eq(examAttemptQuestions.attemptId, id))
      .orderBy(asc(examAttemptQuestions.position));
    return {
      ...attempt,
      questions: rows.map((row) => ({
        ...row,
        markedForReview: row.markedForReview ?? false,
        sequence: row.sequence ?? 0,
      })),
    };
  });
}

/** Seeing an attempt is not enough: a parent and the exam's author can do that too. */
function isAllowedToAnswer(db: Database, claims: UserClaims, attemptId: string) {
  return withUserContext(db, claims, async (tx) => {
    const [attempt] = await tx
      .select({ studentId: examAttempts.studentId })
      .from(examAttempts)
      .where(eq(examAttempts.id, attemptId));
    return !!attempt && (await isTheStudent(tx, claims, attempt.studentId));
  });
}

/** Writes the answers that are newer than what is stored. False when some were not. */
async function storeAnswers(
  tx: UserTransaction,
  attemptId: string,
  saves: AnswerSave[],
): Promise<"stored" | "conflict" | "invalid"> {
  if (saves.length === 0) return "stored";
  const ids = saves.map(({ questionId }) => questionId);
  if (new Set(ids).size !== ids.length) return "invalid";
  const rows = await tx
    .select({
      id: examAttemptQuestions.id,
      content: examAttemptQuestions.content,
      answer: examAnswers.answer,
      markedForReview: examAnswers.markedForReview,
      sequence: examAnswers.sequence,
    })
    .from(examAttemptQuestions)
    .leftJoin(examAnswers, eq(examAnswers.attemptQuestionId, examAttemptQuestions.id))
    .where(
      and(eq(examAttemptQuestions.attemptId, attemptId), inArray(examAttemptQuestions.id, ids)),
    );
  const stored = new Map(rows.map((row) => [row.id, row]));
  const newer: AnswerSave[] = [];
  let hasConflict = false;
  for (const save of saves) {
    const { questionId, answer, markedForReview, sequence } = save;
    const row = stored.get(questionId);
    if (!row || (answer && !answerFits(row.content, answer))) return "invalid";
    if (row.sequence === null || row.sequence < sequence) newer.push(save);
    // The same request again, after its response was lost, is fine. Anything else is from elsewhere.
    else if (
      row.sequence !== sequence ||
      row.markedForReview !== markedForReview ||
      !isDeepStrictEqual(row.answer, answer)
    ) {
      hasConflict = true;
    }
  }
  if (newer.length > 0) {
    await tx
      .insert(examAnswers)
      .values(
        newer.map(({ questionId, ...save }) => ({
          ...save,
          attemptId,
          attemptQuestionId: questionId,
        })),
      )
      .onConflictDoUpdate({
        target: examAnswers.attemptQuestionId,
        set: {
          answer: sql`excluded.answer`,
          markedForReview: sql`excluded.marked_for_review`,
          sequence: sql`excluded.sequence`,
        },
      });
  }
  return hasConflict ? "conflict" : "stored";
}

const SAVE_WINDOW_MS = 60_000;
/** Far more than the page sends. */
export const MAX_SAVES_PER_MINUTE = 120;

export type SaveResult = "saved" | "conflict" | "closed" | "invalid" | "tooMany" | "notFound";

/** Saves answers while the time runs. Sending the same ones twice changes nothing. */
export async function saveAnswers(
  db: Database,
  claims: UserClaims,
  attemptId: string,
  saves: AnswerSave[],
  now = new Date(),
): Promise<SaveResult> {
  if (!(await isAllowedToAnswer(db, claims, attemptId))) return "notFound";
  return withOwnerRights(db, claims, async (tx) => {
    const attempt = await lockAttempt(tx, attemptId);
    if (!attempt) return "notFound";
    if (attempt.status !== "in_progress") return "closed";
    if (isOver(attempt.deadlineAt, now)) {
      await finishAttempt(tx, attempt, now);
      return "closed";
    }
    const isSameWindow = now.getTime() - attempt.saveWindowStartedAt.getTime() < SAVE_WINDOW_MS;
    if (isSameWindow && attempt.saveCount >= MAX_SAVES_PER_MINUTE) return "tooMany";
    await tx
      .update(examAttempts)
      .set(
        isSameWindow
          ? { saveCount: attempt.saveCount + 1 }
          : { saveCount: 1, saveWindowStartedAt: now },
      )
      .where(eq(examAttempts.id, attemptId));
    const result = await storeAnswers(tx, attemptId, saves);
    return result === "stored" ? "saved" : result;
  });
}

export type SubmitResult = "submitted" | "conflict" | "invalid" | "notFound";

/**
 * Saves the last answers, ends the attempt and grades it, all or nothing. Submitting again finds it
 * submitted. If another device saved something newer, the student decides, unless the time is up.
 */
export async function submitAttempt(
  db: Database,
  claims: UserClaims,
  attemptId: string,
  saves: AnswerSave[],
  now = new Date(),
): Promise<SubmitResult> {
  if (!(await isAllowedToAnswer(db, claims, attemptId))) return "notFound";
  return withOwnerRights(db, claims, async (tx) => {
    const attempt = await lockAttempt(tx, attemptId);
    if (!attempt) return "notFound";
    if (attempt.status !== "in_progress") return "submitted";
    if (!isOver(attempt.deadlineAt, now)) {
      const result = await storeAnswers(tx, attemptId, saves);
      if (result === "invalid") return "invalid";
      const isTimeUp = attempt.deadlineAt !== null && now >= attempt.deadlineAt;
      if (result === "conflict" && !isTimeUp) return "conflict";
    }
    await finishAttempt(tx, attempt, now);
    return "submitted";
  });
}

export type ReviewGrade = {
  id: string;
  partId: string | null;
  score: number | null;
  maxScore: number;
  outcome: Outcome;
  method: "automatic" | "teacher";
  comment: string | null;
};
export type ReviewQuestion = {
  id: string;
  sectionTitle: string | null;
  content: QuestionContent;
  answerKey: AnswerKey;
  answer: StudentAnswer | null;
  grades: ReviewGrade[];
};
export type AttemptReview = {
  id: string;
  examId: string;
  assignmentId: string;
  studentId: string;
  student: string;
  number: number;
  settings: AttemptSettings;
  startedAt: Date;
  submittedAt: Date;
  isReleased: boolean;
  /** Null for the student's side until it is released. */
  result: {
    score: number | null;
    maxScore: number;
    passed: boolean | null;
    pendingCount: number;
    /** The author's words about the whole attempt. */
    note: string | null;
  } | null;
  /** Null when the reader may not see the questions with their answers. */
  questions: ReviewQuestion[] | null;
};

/**
 * A submitted attempt. Its author sees everything. The student and their parents see the result once
 * it is released, and the answers only if the exam allowed that when the attempt started.
 */
export async function getReview(
  db: Database,
  claims: UserClaims,
  id: string,
  reader: "author" | "student",
  now = new Date(),
): Promise<AttemptReview | null> {
  const isVisible =
    reader === "author"
      ? sql`${examAttempts.id} in (select app_private.graded_attempt_ids())`
      : sql`${examAttempts.studentId} in (select app_private.managed_student_ids())`;
  const [visible] = await withUserContext(db, claims, (tx) =>
    tx
      .select({ id: examAttempts.id })
      .from(examAttempts)
      .where(and(eq(examAttempts.id, id), isVisible)),
  );
  if (!visible) return null;
  await closeExpiredAttempts(db, claims, eq(examAttempts.id, id), now);

  const review = await withUserContext(db, claims, async (tx) => {
    const [row] = await tx
      .select({
        attempt: examAttempts,
        student: studentProfiles.displayName,
        result: examResults,
      })
      .from(examAttempts)
      .innerJoin(studentProfiles, eq(studentProfiles.id, examAttempts.studentId))
      .leftJoin(examResults, eq(examResults.attemptId, examAttempts.id))
      .where(and(eq(examAttempts.id, id), isVisible));
    if (!row?.attempt.submittedAt) return null;
    const { attempt, student, result } = row;
    const { score, maxScore, passed, pendingCount, note } = result ?? {};
    const isReleased = attempt.resultsReleasedAt !== null;
    const canSeeResult = result !== null && (reader === "author" || isReleased);
    return {
      id: attempt.id,
      examId: attempt.examId,
      assignmentId: attempt.assignmentId,
      studentId: attempt.studentId,
      student,
      number: attempt.number,
      settings: attempt.settings,
      startedAt: attempt.startedAt,
      submittedAt: attempt.submittedAt!,
      isReleased,
      result: canSeeResult
        ? {
            score: score ?? null,
            maxScore: maxScore!,
            passed: passed ?? null,
            pendingCount: pendingCount!,
            note: note ?? null,
          }
        : null,
    };
  });
  if (!review) return null;
  const canSeeAnswers = reader === "author" || (review.isReleased && review.settings.allowReview);
  return { ...review, questions: canSeeAnswers ? await readGraded(db, id) : null };
}

/** With the answer keys, which only the owner's connection can read. The caller has checked. */
async function readGraded(db: Database, attemptId: string): Promise<ReviewQuestion[]> {
  const rows = await db
    .select({
      id: examAttemptQuestions.id,
      sectionTitle: examAttemptQuestions.sectionTitle,
      content: examAttemptQuestions.content,
      answerKey: examAttemptQuestions.answerKey,
      answer: examAnswers.answer,
    })
    .from(examAttemptQuestions)
    .leftJoin(examAnswers, eq(examAnswers.attemptQuestionId, examAttemptQuestions.id))
    .where(eq(examAttemptQuestions.attemptId, attemptId))
    .orderBy(asc(examAttemptQuestions.position));
  const columns = {
    id: gradingRecords.id,
    partId: gradingRecords.partId,
    score: gradingRecords.score,
    maxScore: gradingRecords.maxScore,
    outcome: gradingRecords.outcome,
    method: gradingRecords.method,
    comment: gradingRecords.comment,
  };
  const grades = await db
    .select({ questionId: gradingRecords.attemptQuestionId, grade: columns })
    .from(gradingRecords)
    .where(eq(gradingRecords.attemptId, attemptId));
  return rows.map((row) => ({
    ...row,
    grades: grades.filter(({ questionId }) => questionId === row.id).map(({ grade }) => grade),
  }));
}
