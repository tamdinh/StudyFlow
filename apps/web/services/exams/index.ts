import "server-only";
import { randomUUID } from "node:crypto";
import { withUserContext, type Database, type UserTransaction } from "@studyflow/database";
import {
  examAssignments,
  examAttempts,
  examQuestions,
  examResults,
  exams,
  examSections,
  grades,
  questions,
  questionVersions,
  subjects,
} from "@studyflow/database/schema";
import { arrangeQuestions, findExamProblems, type ExamProblem } from "@studyflow/exam-engine";
import {
  excerpt,
  questionBodySchema,
  type ExcerptPart,
  type QuestionBody,
  type QuestionType,
} from "@studyflow/question-schema";
import { sumScores } from "@studyflow/scoring-engine";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { and, asc, count, desc, eq, gt, gte, ne, sql } from "drizzle-orm";
import {
  MAX_EXAM_QUESTIONS,
  type ExamDetails,
  type ExamInput,
  type ExamStatus,
} from "@/lib/exam-schemas";

export type ExamSummary = {
  id: string;
  title: string;
  status: ExamStatus;
  mode: ExamDetails["mode"];
  subject: string;
  grade: string;
  questionCount: number;
  assignmentCount: number;
  /** Submitted attempts with answers that wait for a person. */
  ungradedCount: number;
  updatedAt: Date;
};

/** The user's own exams, last changed first. Archived ones are apart. */
export function listExams(
  db: Database,
  claims: UserClaims,
  { archived }: { archived: boolean },
): Promise<ExamSummary[]> {
  return withUserContext(db, claims, async (tx) => {
    const questionCounts = tx
      .select({ examId: examQuestions.examId, total: count().as("question_total") })
      .from(examQuestions)
      .groupBy(examQuestions.examId)
      .as("question_counts");
    const assignmentCounts = tx
      .select({ examId: examAssignments.examId, total: count().as("assignment_total") })
      .from(examAssignments)
      .groupBy(examAssignments.examId)
      .as("assignment_counts");
    const ungradedCounts = tx
      .select({ examId: examAttempts.examId, total: count().as("ungraded_total") })
      .from(examAttempts)
      .innerJoin(examResults, eq(examResults.attemptId, examAttempts.id))
      .where(gt(examResults.pendingCount, 0))
      .groupBy(examAttempts.examId)
      .as("ungraded_counts");
    const rows = await tx
      .select({
        id: exams.id,
        title: exams.title,
        status: exams.status,
        mode: exams.mode,
        subject: subjects.name,
        grade: grades.name,
        questionCount: questionCounts.total,
        assignmentCount: assignmentCounts.total,
        ungradedCount: ungradedCounts.total,
        updatedAt: exams.updatedAt,
      })
      .from(exams)
      .innerJoin(subjects, eq(subjects.id, exams.subjectId))
      .innerJoin(grades, eq(grades.id, exams.gradeId))
      .leftJoin(questionCounts, eq(questionCounts.examId, exams.id))
      .leftJoin(assignmentCounts, eq(assignmentCounts.examId, exams.id))
      .leftJoin(ungradedCounts, eq(ungradedCounts.examId, exams.id))
      .where(
        and(
          eq(exams.createdBy, claims.sub),
          archived ? eq(exams.status, "archived") : ne(exams.status, "archived"),
        ),
      )
      .orderBy(desc(exams.updatedAt), asc(exams.id));
    return rows.map((row) => ({
      ...row,
      questionCount: row.questionCount ?? 0,
      assignmentCount: row.assignmentCount ?? 0,
      ungradedCount: row.ungradedCount ?? 0,
    }));
  });
}

export type ExamQuestion = {
  id: string;
  type: QuestionType;
  excerpt: ExcerptPart[];
  /** Null for the question's own score. */
  points: number | null;
  /** The question's own score. */
  score: number;
  body: QuestionBody;
  version: number;
};
export type Exam = ExamDetails & {
  id: string;
  status: ExamStatus;
  isOfficial: boolean;
  subject: string;
  grade: string;
  sections: { title: string | null; questions: ExamQuestion[] }[];
  totalScore: number;
};

/** The questions of a passage carry their own scores, so an exam cannot give it another one. */
export const pointsOf = (question: { type: QuestionType; points: number | null; score: number }) =>
  question.type === "reading" ? question.score : (question.points ?? question.score);

/** The sections and questions of an exam, as the questions were last published. */
export async function readSections(tx: UserTransaction, examId: string) {
  const sections = await tx
    .select({ id: examSections.id, title: examSections.title })
    .from(examSections)
    .where(eq(examSections.examId, examId))
    .orderBy(asc(examSections.position));
  const rows = await tx
    .select({
      sectionId: examQuestions.sectionId,
      id: questions.id,
      type: questions.type,
      points: examQuestions.points,
      score: questionVersions.score,
      version: questionVersions.version,
      content: questionVersions.content,
      answerKey: questionVersions.answerKey,
    })
    .from(examQuestions)
    .innerJoin(questions, eq(questions.id, examQuestions.questionId))
    .innerJoin(
      questionVersions,
      and(
        eq(questionVersions.questionId, questions.id),
        eq(questionVersions.version, questions.publishedVersion),
      ),
    )
    .where(eq(examQuestions.examId, examId))
    .orderBy(asc(examQuestions.position));
  return sections.map(({ id, title }) => ({
    title,
    questions: rows
      .filter(({ sectionId }) => sectionId === id)
      .map((row): ExamQuestion => ({
        id: row.id,
        type: row.type,
        points: row.points,
        score: row.score,
        version: row.version,
        excerpt: excerpt(row.content.prompt),
        body: questionBodySchema.parse({ content: row.content, answerKey: row.answerKey }),
      })),
  }));
}

/** Null when there is no such exam, or when it is someone else's. */
export function getExam(db: Database, claims: UserClaims, id: string): Promise<Exam | null> {
  return withUserContext(db, claims, async (tx) => {
    const [row] = await tx
      .select({ exam: exams, subject: subjects.name, grade: grades.name })
      .from(exams)
      .innerJoin(subjects, eq(subjects.id, exams.subjectId))
      .innerJoin(grades, eq(grades.id, exams.gradeId))
      .where(and(eq(exams.id, id), eq(exams.createdBy, claims.sub)));
    if (!row) return null;
    const sections = await readSections(tx, id);
    return {
      ...row.exam,
      subject: row.subject,
      grade: row.grade,
      sections,
      totalScore: sumScores(sections.flatMap((section) => section.questions.map(pointsOf))),
    };
  });
}

export type ExamSaveResult = { id: string } | "notFound" | "official" | ExamProblem[];

async function writeSections(
  tx: UserTransaction,
  ownerId: string,
  examId: string,
  sections: ExamInput["sections"],
) {
  const rows = sections.map((section) => ({ ...section, id: randomUUID() }));
  if (rows.length === 0) return;
  await tx
    .insert(examSections)
    .values(rows.map(({ id, title }, position) => ({ id, title, position, examId, ownerId })));
  const contents = rows.flatMap(({ id: sectionId, questions: list }) =>
    list.map((question, position) => ({ ...question, sectionId, position, examId, ownerId })),
  );
  if (contents.length > 0) await tx.insert(examQuestions).values(contents);
}

/** Whether all questions are the user's own and were published. */
async function canUse(tx: UserTransaction, { sections }: ExamInput): Promise<boolean> {
  const ids = sections.flatMap((section) => section.questions.map(({ questionId }) => questionId));
  if (ids.length === 0) return true;
  const [found] = await tx
    .select({ total: count() })
    .from(questions)
    .where(and(sql`${questions.id} in ${ids}`, sql`${questions.publishedVersion} is not null`));
  return found?.total === ids.length;
}

/** Whether the input has the exam's questions, all of them and in the same order. */
async function keepsQuestions(
  tx: UserTransaction,
  examId: string,
  { sections }: ExamInput,
): Promise<boolean> {
  const present = await tx
    .select({ id: examQuestions.questionId })
    .from(examQuestions)
    .innerJoin(examSections, eq(examSections.id, examQuestions.sectionId))
    .where(eq(examQuestions.examId, examId))
    .orderBy(asc(examSections.position), asc(examQuestions.position));
  const wanted = sections.flatMap((section) => section.questions.map((each) => each.questionId));
  return wanted.length === present.length && present.every(({ id }, index) => id === wanted[index]);
}

/**
 * Creates an exam when there is no `id`. A published exam has to stay complete, and an official one
 * keeps its questions. Attempts that have
 * started keep what they started with; new ones get the changes.
 */
export function saveExam(
  db: Database,
  claims: UserClaims,
  id: string | null,
  input: ExamInput,
): Promise<ExamSaveResult> {
  return withUserContext(db, claims, async (tx) => {
    if (!(await canUse(tx, input))) return "notFound";
    const examId = id ?? randomUUID();
    if (id === null) {
      await tx.insert(exams).values({ ...input.details, id: examId, createdBy: claims.sub });
    } else {
      const exam = await lockExam(tx, claims, id);
      if (!exam || exam.status === "archived") return "notFound";
      if (exam.isOfficial && !(await keepsQuestions(tx, id, input))) return "official";
      if (exam.status === "published") {
        const problems = findExamProblems({ ...input.details, sections: input.sections });
        if (problems.length > 0) return problems;
      }
      await tx.update(exams).set(input.details).where(eq(exams.id, id));
      await tx.delete(examSections).where(eq(examSections.examId, id));
    }
    await writeSections(tx, claims.sub, examId, input.sections);
    return { id: examId };
  });
}

/** Makes changes to one exam happen one after the other. */
export async function lockExam(tx: UserTransaction, claims: UserClaims, id: string) {
  const [exam] = await tx
    .select()
    .from(exams)
    .where(and(eq(exams.id, id), eq(exams.createdBy, claims.sub)))
    .for("update");
  return exam ?? null;
}

/**
 * Puts a question of the exam's document behind the first of `after` that is in the exam, or else at
 * the beginning. Leaves an exam alone that is no draft any more, or is full: its owner may have finished
 * it without the question. An official paper is not complete without it, so it takes it also when
 * published.
 */
export async function addImportedQuestion(
  tx: UserTransaction,
  claims: UserClaims,
  examId: string,
  questionId: string,
  after: string[],
): Promise<void> {
  const exam = await lockExam(tx, claims, examId);
  if (!exam || exam.status === "archived") return;
  if (exam.status === "published" && !exam.isOfficial) return;
  const present = await tx
    .select({
      sectionId: examQuestions.sectionId,
      questionId: examQuestions.questionId,
      position: examQuestions.position,
    })
    .from(examQuestions)
    .where(eq(examQuestions.examId, examId));
  if (present.length >= MAX_EXAM_QUESTIONS) return;
  const previous = after
    .map((id) => present.find((question) => question.questionId === id))
    .find((question) => question !== undefined);
  let sectionId = previous?.sectionId;
  if (!sectionId) {
    const [first] = await tx
      .select({ id: examSections.id })
      .from(examSections)
      .where(eq(examSections.examId, examId))
      .orderBy(asc(examSections.position))
      .limit(1);
    sectionId = first?.id ?? randomUUID();
    if (!first) {
      await tx
        .insert(examSections)
        .values({ id: sectionId, title: null, position: 0, examId, ownerId: claims.sub });
    }
  }
  const position = previous ? previous.position + 1 : 0;
  // Users may not change these rows, only remove and add them, as when an exam is saved.
  const later = await tx
    .delete(examQuestions)
    .where(and(eq(examQuestions.sectionId, sectionId), gte(examQuestions.position, position)))
    .returning({
      questionId: examQuestions.questionId,
      position: examQuestions.position,
      points: examQuestions.points,
    });
  const moved = later.map((question) => ({ ...question, position: question.position + 1 }));
  await tx.insert(examQuestions).values(
    [{ questionId, position, points: null }, ...moved].map((question) => ({
      ...question,
      sectionId,
      examId,
      ownerId: claims.sub,
    })),
  );
}

/** Lets the exam be assigned. Refuses one that is not complete. */
export function publishExam(db: Database, claims: UserClaims, id: string): Promise<ExamSaveResult> {
  return withUserContext(db, claims, async (tx) => {
    const exam = await lockExam(tx, claims, id);
    if (!exam || exam.status === "archived") return "notFound";
    const problems = findExamProblems({ ...exam, sections: await readSections(tx, id) });
    if (problems.length > 0) return problems;
    await tx.update(exams).set({ status: "published" }).where(eq(exams.id, id));
    return { id };
  });
}

/** Marks an exam as a copy of an official paper, which locks its questions, or takes the mark away. */
export async function setExamOfficial(
  db: Database,
  claims: UserClaims,
  id: string,
  isOfficial: boolean,
): Promise<boolean> {
  const changed = await withUserContext(db, claims, (tx) =>
    tx
      .update(exams)
      .set({ isOfficial })
      .where(and(eq(exams.id, id), eq(exams.createdBy, claims.sub)))
      .returning({ id: exams.id }),
  );
  return changed.length > 0;
}

/** An archived exam cannot be started any more. Restoring one makes it a draft, to be checked again. */
export function setExamArchived(
  db: Database,
  claims: UserClaims,
  id: string,
  archived: boolean,
): Promise<boolean> {
  return withUserContext(db, claims, async (tx) => {
    const exam = await lockExam(tx, claims, id);
    if (!exam || (exam.status === "archived") === archived) return false;
    await tx
      .update(exams)
      .set({ status: archived ? "archived" : "draft" })
      .where(eq(exams.id, id));
    return true;
  });
}

/** Only for an exam that nobody was given. Others are archived, because students' work hangs on them. */
export async function deleteExam(db: Database, claims: UserClaims, id: string): Promise<boolean> {
  const deleted = await withUserContext(db, claims, (tx) =>
    tx.delete(exams).where(eq(exams.id, id)).returning({ id: exams.id }),
  );
  return deleted.length > 0;
}

/** The questions as a student would get them now, without the answers. */
export function previewQuestions(exam: Exam) {
  return arrangeQuestions(
    exam.sections.map(({ title, questions: list }) => ({
      questions: list.map((question) => ({
        id: question.id,
        sectionTitle: title,
        maxScore: pointsOf(question),
        content: question.body.content,
      })),
    })),
    exam,
  );
}
