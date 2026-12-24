import "server-only";
import { withOwnerRights, withUserContext, type Database } from "@studyflow/database";
import {
  examAssignments,
  examAttempts,
  examResults,
  exams,
  studentProfiles,
  subjects,
} from "@studyflow/database/schema";
import { availability, closingTime, type Availability } from "@studyflow/exam-engine";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { and, asc, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { AssignmentInput, ExamDetails } from "@/lib/exam-schemas";
import { closeExpiredAttempts } from "@/services/attempts";
import { lockExam } from "@/services/exams";

const FOREIGN_KEY_VIOLATION = "23503";

export type AssignResult = "assigned" | "notFound" | "notPublished";

/**
 * Gives an exam to students. One who has it but has not started gets the new deadline and limit; one
 * who has started gets it again. The database refuses students that the user may not see.
 */
export function assignExam(
  db: Database,
  claims: UserClaims,
  examId: string,
  { studentIds, dueAt, maxAttempts }: AssignmentInput,
): Promise<AssignResult> {
  return withUserContext(db, claims, async (tx) => {
    const exam = await lockExam(tx, claims, examId);
    if (!exam) return "notFound";
    if (exam.status !== "published") return "notPublished";
    const unstarted = await tx
      .select({ id: examAssignments.id, studentId: examAssignments.studentId })
      .from(examAssignments)
      .leftJoin(examAttempts, eq(examAttempts.assignmentId, examAssignments.id))
      .where(
        and(
          eq(examAssignments.examId, examId),
          inArray(examAssignments.studentId, studentIds),
          isNull(examAttempts.id),
        ),
      );
    if (unstarted.length > 0) {
      await tx
        .update(examAssignments)
        .set({ dueAt, maxAttempts })
        .where(
          inArray(
            examAssignments.id,
            unstarted.map(({ id }) => id),
          ),
        );
    }
    const others = studentIds.filter((id) => !unstarted.some(({ studentId }) => studentId === id));
    if (others.length > 0) {
      await tx.insert(examAssignments).values(
        others.map((studentId) => ({
          examId,
          studentId,
          createdBy: claims.sub,
          dueAt,
          maxAttempts,
        })),
      );
    }
    return "assigned";
  });
}

/** Takes an exam back. Impossible once the student has started. */
export async function withdrawAssignment(
  db: Database,
  claims: UserClaims,
  id: string,
): Promise<"withdrawn" | "started" | "notFound"> {
  try {
    const deleted = await withUserContext(db, claims, (tx) =>
      tx
        .delete(examAssignments)
        .where(eq(examAssignments.id, id))
        .returning({ id: examAssignments.id }),
    );
    return deleted.length > 0 ? "withdrawn" : "notFound";
  } catch (error) {
    const { code, cause } = error as { code?: string; cause?: { code?: string } };
    // The driver's own error when it was checked at the end of the transaction.
    if ((cause?.code ?? code) === FOREIGN_KEY_VIOLATION) return "started";
    throw error;
  }
}

export type AttemptSummary = {
  id: string;
  assignmentId: string;
  number: number;
  status: "in_progress" | "submitted";
  startedAt: Date;
  submittedAt: Date | null;
  isReleased: boolean;
  allowReview: boolean;
  /** Null until it is submitted and, for the student's side, released. */
  result: {
    score: number | null;
    maxScore: number;
    passed: boolean | null;
    note: string | null;
  } | null;
};

const attemptColumns = {
  id: examAttempts.id,
  assignmentId: examAttempts.assignmentId,
  number: examAttempts.number,
  status: examAttempts.status,
  startedAt: examAttempts.startedAt,
  submittedAt: examAttempts.submittedAt,
  releasedAt: examAttempts.resultsReleasedAt,
  settings: examAttempts.settings,
  score: examResults.score,
  maxScore: examResults.maxScore,
  passed: examResults.passed,
  note: examResults.note,
};

function toSummary(row: {
  [Column in keyof typeof attemptColumns]: (typeof attemptColumns)[Column]["_"]["data"] | null;
}): AttemptSummary {
  const { releasedAt, settings, score, maxScore, passed, note, ...attempt } = row;
  return {
    ...(attempt as Omit<AttemptSummary, "isReleased" | "allowReview" | "result">),
    isReleased: releasedAt !== null,
    allowReview: settings!.allowReview,
    result: maxScore === null ? null : { score, maxScore, passed, note },
  };
}

export type ExamAssignment = {
  id: string;
  student: string;
  dueAt: Date | null;
  maxAttempts: number | null;
  /** Oldest first. */
  attempts: AttemptSummary[];
};

/** Who has an exam and how far they are, for its author. */
export async function listExamAssignments(
  db: Database,
  claims: UserClaims,
  examId: string,
): Promise<ExamAssignment[]> {
  const isOwn = await withUserContext(db, claims, (tx) =>
    tx
      .select({ id: exams.id })
      .from(exams)
      .where(and(eq(exams.id, examId), eq(exams.createdBy, claims.sub))),
  );
  if (isOwn.length === 0) return [];
  await closeExpiredAttempts(db, claims, eq(examAttempts.examId, examId));
  return withUserContext(db, claims, async (tx) => {
    const assignments = await tx
      .select({
        id: examAssignments.id,
        student: studentProfiles.displayName,
        dueAt: examAssignments.dueAt,
        maxAttempts: examAssignments.maxAttempts,
      })
      .from(examAssignments)
      .innerJoin(studentProfiles, eq(studentProfiles.id, examAssignments.studentId))
      .where(eq(examAssignments.examId, examId))
      .orderBy(
        asc(studentProfiles.displayName),
        asc(studentProfiles.id),
        desc(examAssignments.createdAt),
      );
    const attempts = await tx
      .select(attemptColumns)
      .from(examAttempts)
      .leftJoin(examResults, eq(examResults.attemptId, examAttempts.id))
      .where(eq(examAttempts.examId, examId))
      .orderBy(asc(examAttempts.number));
    return assignments.map((assignment) => ({
      ...assignment,
      attempts: attempts
        .filter(({ assignmentId }) => assignmentId === assignment.id)
        .map(toSummary),
    }));
  });
}

/** Shows students the results of an exam that keeps them back. Returns how many were released. */
export async function releaseResults(
  db: Database,
  claims: UserClaims,
  examId: string,
): Promise<number> {
  const attempts = await withUserContext(db, claims, (tx) =>
    tx
      .select({ id: examAttempts.id })
      .from(examAttempts)
      .where(
        and(
          eq(examAttempts.examId, examId),
          eq(examAttempts.status, "submitted"),
          isNull(examAttempts.resultsReleasedAt),
          sql`${examAttempts.id} in (select app_private.graded_attempt_ids())`,
        ),
      ),
  );
  if (attempts.length === 0) return 0;
  const released = await withOwnerRights(db, claims, (tx) =>
    tx
      .update(examAttempts)
      .set({ resultsReleasedAt: new Date() })
      .where(
        and(
          inArray(
            examAttempts.id,
            attempts.map(({ id }) => id),
          ),
          isNull(examAttempts.resultsReleasedAt),
        ),
      )
      .returning({ id: examAttempts.id }),
  );
  return released.length;
}

export type StudentAssignment = {
  id: string;
  title: string;
  description: string | null;
  /** Null when it is a subject that only the exam's author has. */
  subject: string | null;
  mode: ExamDetails["mode"];
  durationMinutes: number | null;
  startsAt: Date | null;
  closesAt: Date | null;
  maxAttempts: number | null;
  /** For a new attempt. One in progress can always be continued. */
  availability: Availability;
  /** Oldest first. */
  attempts: AttemptSummary[];
};

/** What a student was given, newest first. The caller has checked that the user may see them. */
export async function listStudentAssignments(
  db: Database,
  claims: UserClaims,
  studentId: string,
  now = new Date(),
): Promise<StudentAssignment[]> {
  await closeExpiredAttempts(db, claims, eq(examAttempts.studentId, studentId), now);
  return withUserContext(db, claims, async (tx) => {
    const rows = await tx
      .select({
        id: examAssignments.id,
        dueAt: examAssignments.dueAt,
        ownLimit: examAssignments.maxAttempts,
        exam: exams,
        subject: subjects.name,
      })
      .from(examAssignments)
      .innerJoin(exams, eq(exams.id, examAssignments.examId))
      .leftJoin(subjects, eq(subjects.id, exams.subjectId))
      .where(eq(examAssignments.studentId, studentId))
      .orderBy(desc(examAssignments.createdAt), asc(examAssignments.id));
    const attempts = await tx
      .select(attemptColumns)
      .from(examAttempts)
      .leftJoin(examResults, eq(examResults.attemptId, examAttempts.id))
      .where(eq(examAttempts.studentId, studentId))
      .orderBy(asc(examAttempts.number));
    return rows.map(({ id, dueAt, ownLimit, exam, subject }) => {
      const own = attempts
        .filter(({ assignmentId }) => assignmentId === id)
        .map(toSummary)
        // The author of the exam may be reading this as a parent. It shows what the student sees.
        .map((attempt) => (attempt.isReleased ? attempt : { ...attempt, result: null }));
      const closesAt = closingTime(exam, { dueAt });
      const maxAttempts = ownLimit ?? exam.maxAttempts;
      const { startsAt } = exam;
      return {
        id,
        title: exam.title,
        description: exam.description,
        subject,
        mode: exam.mode,
        durationMinutes: exam.durationMinutes,
        startsAt,
        closesAt,
        maxAttempts,
        availability:
          exam.status === "published"
            ? availability({ startsAt, closesAt, maxAttempts, attemptCount: own.length }, now)
            : "closed",
        attempts: own,
      };
    });
  });
}

export type ChildResult = {
  studentId: string;
  student: string;
  examId: string;
  title: string;
  subject: string;
  /**
   * Newest first. They are numbered in the order they were handed in, also across the times the exam
   * was given again, which each count their own attempts from one.
   */
  attempts: {
    id: string;
    number: number;
    submittedAt: Date;
    /** Null while answers wait for a person. */
    score: number | null;
    maxScore: number;
  }[];
  /**
   * How the child can do it again: by themselves while an assignment is `open`, else only if it is
   * given again. Null when giving it would not help, because it is archived or its time is over.
   */
  retake: "open" | "give" | null;
};

/**
 * What children handed in of the user's own exams, together per child and exam. The one handed in last
 * comes first.
 */
export async function listChildResults(
  db: Database,
  claims: UserClaims,
  now = new Date(),
): Promise<ChildResult[]> {
  const own = await withUserContext(db, claims, (tx) =>
    tx.select({ id: exams.id }).from(exams).where(eq(exams.createdBy, claims.sub)),
  );
  if (own.length === 0) return [];
  const ids = own.map(({ id }) => id);
  await closeExpiredAttempts(db, claims, inArray(examAttempts.examId, ids), now);
  return withUserContext(db, claims, async (tx) => {
    const rows = await tx
      .select({
        id: examAttempts.id,
        studentId: examAttempts.studentId,
        student: studentProfiles.displayName,
        examId: examAttempts.examId,
        title: exams.title,
        subject: subjects.name,
        // Counted before the limit, so it stays right when old attempts are left out.
        number: sql<number>`row_number() over (
          partition by ${examAttempts.studentId}, ${examAttempts.examId}
          order by ${examAttempts.submittedAt}, ${examAttempts.id}
        )`.mapWith(Number),
        submittedAt: examAttempts.submittedAt,
        score: examResults.score,
        maxScore: examResults.maxScore,
      })
      .from(examAttempts)
      .innerJoin(exams, eq(exams.id, examAttempts.examId))
      .innerJoin(subjects, eq(subjects.id, exams.subjectId))
      .innerJoin(studentProfiles, eq(studentProfiles.id, examAttempts.studentId))
      .innerJoin(examResults, eq(examResults.attemptId, examAttempts.id))
      .where(and(inArray(examAttempts.examId, ids), eq(examAttempts.status, "submitted")))
      .orderBy(desc(examAttempts.submittedAt), asc(examAttempts.id))
      .limit(200);
    if (rows.length === 0) return [];
    const assignments = await tx
      .select({
        studentId: examAssignments.studentId,
        dueAt: examAssignments.dueAt,
        ownLimit: examAssignments.maxAttempts,
        exam: exams,
        attemptCount: count(examAttempts.id),
        inProgress: sql<boolean>`coalesce(bool_or(${examAttempts.status} = 'in_progress'), false)`,
      })
      .from(examAssignments)
      .innerJoin(exams, eq(exams.id, examAssignments.examId))
      .leftJoin(examAttempts, eq(examAttempts.assignmentId, examAssignments.id))
      .where(
        inArray(
          examAssignments.examId,
          rows.map(({ examId }) => examId),
        ),
      )
      .groupBy(examAssignments.id, exams.id);
    const isOpen = ({
      exam,
      dueAt,
      ownLimit,
      attemptCount,
      inProgress,
    }: (typeof assignments)[0]) => {
      const state = availability(
        {
          startsAt: exam.startsAt,
          closesAt: closingTime(exam, { dueAt }),
          maxAttempts: ownLimit ?? exam.maxAttempts,
          attemptCount,
        },
        now,
      );
      // As on the child's desk: one in progress goes on, a new one needs a published exam.
      return (
        inProgress || (exam.status === "published" && (state === "open" || state === "notYet"))
      );
    };
    const results = new Map<string, ChildResult>();
    for (const { id, number, submittedAt, score, maxScore, ...of } of rows) {
      const key = `${of.studentId} ${of.examId}`;
      let result = results.get(key);
      if (!result) {
        const given = assignments.filter(
          (each) => each.studentId === of.studentId && each.exam.id === of.examId,
        );
        const exam = given[0]?.exam;
        const couldGive =
          exam?.status === "published" && (exam.endsAt === null || exam.endsAt > now);
        result = {
          ...of,
          attempts: [],
          retake: given.some(isOpen) ? "open" : couldGive ? "give" : null,
        };
        results.set(key, result);
      }
      result.attempts.push({ id, number, submittedAt: submittedAt!, score, maxScore });
    }
    return [...results.values()];
  });
}
