import type { ExamMode } from "@studyflow/exam-engine";
import type { AnswerKey, QuestionContent, StudentAnswer } from "@studyflow/question-schema";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgPolicy,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { authenticatedRole, authUid } from "drizzle-orm/supabase";
import { isTrimmed, primaryId, timestamps } from "./columns.ts";
import { grades, subjects } from "./curriculum.ts";
import { managedStudentIds, profiles, studentProfiles, taughtStudentIds } from "./identity.ts";
import { questions } from "./questions.ts";
import { hiddenInStudentMode, inStudentMode } from "./student-mode-policies.ts";

export const examMode = pgEnum("exam_mode", ["practice", "timed", "homework"]);
export const examStatus = pgEnum("exam_status", ["draft", "published", "archived"]);
/** When a student sees the result: on submitting, or when the exam's author releases it. */
export const resultRelease = pgEnum("result_release", ["immediate", "manual"]);

const time = (name: string) => timestamp(name, { withTimezone: true });
const score = (name: string) => numeric(name, { precision: 8, scale: 2, mode: "number" });

/** An exam belongs to one person. Students see it once it is assigned to them, without questions. */
export const exams = pgTable(
  "exams",
  {
    id: primaryId(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    status: examStatus("status").notNull().default("draft"),
    title: text("title").notNull(),
    /** Instructions that a student reads before starting. */
    description: text("description"),
    subjectId: uuid("subject_id")
      .notNull()
      .references(() => subjects.id),
    gradeId: uuid("grade_id")
      .notNull()
      .references(() => grades.id),
    mode: examMode("mode").notNull(),
    durationMinutes: smallint("duration_minutes"),
    /** Percent of the total score. Null when there is no pass mark. */
    passingPercent: smallint("passing_percent"),
    startsAt: time("starts_at"),
    endsAt: time("ends_at"),
    /** Null for no limit. */
    maxAttempts: smallint("max_attempts"),
    shuffleQuestions: boolean("shuffle_questions").notNull(),
    shuffleOptions: boolean("shuffle_options").notNull(),
    resultRelease: resultRelease("result_release").notNull(),
    /** Whether a released result includes the questions with their answers. */
    allowReview: boolean("allow_review").notNull(),
    /**
     * A copy of an official paper. Its author cannot add, remove or move questions until they take the
     * mark away; only approving a question of its document still puts it in.
     */
    isOfficial: boolean("is_official").notNull().default(false),
    ...timestamps(),
  },
  (table) => [
    unique("exams_id_created_by_unique").on(table.id, table.createdBy),
    index("exams_created_by_updated_at_index").on(table.createdBy, table.updatedAt),
    index("exams_subject_id_index").on(table.subjectId),
    index("exams_grade_id_index").on(table.gradeId),
    check("exams_title_check", isTrimmed(table.title, 200)),
    check("exams_description_check", isTrimmed(table.description, 5000)),
    check("exams_duration_check", sql`${table.durationMinutes} between 1 and 1440`),
    check("exams_passing_percent_check", sql`${table.passingPercent} between 1 and 100`),
    check("exams_max_attempts_check", sql`${table.maxAttempts} between 1 and 100`),
    pgPolicy("exams_select", {
      for: "select",
      to: authenticatedRole,
      using: sql`(${table.createdBy} = ${authUid} and not ${inStudentMode}) or ${table.id} in (select exam_id from exam_assignments where student_id in ${managedStudentIds})`,
    }),
    pgPolicy("exams_insert_own", {
      for: "insert",
      to: authenticatedRole,
      withCheck: sql`${table.createdBy} = ${authUid} and not ${inStudentMode} and ${table.subjectId} in (select id from subjects)`,
    }),
    pgPolicy("exams_update_own", {
      for: "update",
      to: authenticatedRole,
      using: sql`${table.createdBy} = ${authUid} and not ${inStudentMode}`,
      withCheck: sql`${table.createdBy} = ${authUid} and ${table.subjectId} in (select id from subjects)`,
    }),
    pgPolicy("exams_delete_own", {
      for: "delete",
      to: authenticatedRole,
      using: sql`${table.createdBy} = ${authUid} and not ${inStudentMode} and not (select app_private.is_assigned(${table.id}))`,
    }),
  ],
);

/** The parts of an exam, in order. Each has at least one question once the exam is published. */
export const examSections = pgTable(
  "exam_sections",
  {
    id: primaryId(),
    examId: uuid("exam_id").notNull(),
    ownerId: uuid("owner_id").notNull(),
    position: smallint("position").notNull(),
    title: text("title"),
    ...timestamps(),
  },
  (table) => [
    unique("exam_sections_exam_id_position_unique").on(table.examId, table.position),
    unique("exam_sections_id_exam_id_owner_id_unique").on(table.id, table.examId, table.ownerId),
    foreignKey({
      name: "exam_sections_exam_fk",
      columns: [table.examId, table.ownerId],
      foreignColumns: [exams.id, exams.createdBy],
    }).onDelete("cascade"),
    check("exam_sections_title_check", isTrimmed(table.title, 200)),
    pgPolicy("exam_sections_own", {
      for: "all",
      to: authenticatedRole,
      using: sql`${table.ownerId} = ${authUid}`,
      withCheck: sql`${table.ownerId} = ${authUid}`,
    }),
    hiddenInStudentMode("exam_sections"),
  ],
);

/** The foreign keys allow only questions of the exam's own author. */
export const examQuestions = pgTable(
  "exam_questions",
  {
    id: primaryId(),
    examId: uuid("exam_id").notNull(),
    sectionId: uuid("section_id").notNull(),
    ownerId: uuid("owner_id").notNull(),
    questionId: uuid("question_id").notNull(),
    position: smallint("position").notNull(),
    /** What it is worth in this exam. Null for the question's own score. */
    points: score("points"),
    ...timestamps(),
  },
  (table) => [
    unique("exam_questions_exam_id_question_id_unique").on(table.examId, table.questionId),
    unique("exam_questions_section_id_position_unique").on(table.sectionId, table.position),
    index("exam_questions_question_id_index").on(table.questionId),
    foreignKey({
      name: "exam_questions_section_fk",
      columns: [table.sectionId, table.examId, table.ownerId],
      foreignColumns: [examSections.id, examSections.examId, examSections.ownerId],
    }).onDelete("cascade"),
    foreignKey({
      name: "exam_questions_question_fk",
      columns: [table.questionId, table.ownerId],
      foreignColumns: [questions.id, questions.createdBy],
    }),
    check("exam_questions_points_check", sql`${table.points} > 0`),
    pgPolicy("exam_questions_own", {
      for: "all",
      to: authenticatedRole,
      using: sql`${table.ownerId} = ${authUid}`,
      withCheck: sql`${table.ownerId} = ${authUid}`,
    }),
    hiddenInStudentMode("exam_questions"),
  ],
);

/**
 * An exam given to one student. Giving it again after they have started makes a new row, with its own
 * deadline and attempts. Its author sees it only as long as they may see the student.
 */
export const examAssignments = pgTable(
  "exam_assignments",
  {
    id: primaryId(),
    examId: uuid("exam_id").notNull(),
    createdBy: uuid("created_by").notNull(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => studentProfiles.id, { onDelete: "cascade" }),
    dueAt: time("due_at"),
    /** Null for the exam's own limit. */
    maxAttempts: smallint("max_attempts"),
    ...timestamps(),
  },
  (table) => [
    unique("exam_assignments_id_exam_id_student_id_unique").on(
      table.id,
      table.examId,
      table.studentId,
    ),
    index("exam_assignments_exam_id_index").on(table.examId, table.createdBy),
    index("exam_assignments_student_id_index").on(table.studentId),
    foreignKey({
      name: "exam_assignments_exam_fk",
      columns: [table.examId, table.createdBy],
      foreignColumns: [exams.id, exams.createdBy],
    }).onDelete("cascade"),
    check("exam_assignments_max_attempts_check", sql`${table.maxAttempts} between 1 and 100`),
    pgPolicy("exam_assignments_select", {
      for: "select",
      to: authenticatedRole,
      using: sql`${table.studentId} in ${managedStudentIds} or (${table.createdBy} = ${authUid} and ${table.studentId} in ${taughtStudentIds})`,
    }),
    pgPolicy("exam_assignments_insert", {
      for: "insert",
      to: authenticatedRole,
      withCheck: sql`${table.createdBy} = ${authUid} and not ${inStudentMode} and (${table.studentId} in ${managedStudentIds} or ${table.studentId} in ${taughtStudentIds})`,
    }),
    pgPolicy("exam_assignments_update", {
      for: "update",
      to: authenticatedRole,
      using: sql`${table.createdBy} = ${authUid} and not ${inStudentMode}`,
      withCheck: sql`${table.createdBy} = ${authUid}`,
    }),
    // The foreign key of `exam_attempts` refuses it once the student has started.
    pgPolicy("exam_assignments_delete", {
      for: "delete",
      to: authenticatedRole,
      using: sql`${table.createdBy} = ${authUid} and not ${inStudentMode}`,
    }),
  ],
);

export const attemptStatus = pgEnum("attempt_status", ["in_progress", "submitted"]);

/** The exam's settings as they were when the attempt started. */
export type AttemptSettings = {
  title: string;
  description: string | null;
  mode: ExamMode;
  passingPercent: number | null;
  allowReview: boolean;
};

/** Attempts whose exam the current user wrote, for students they may see. */
const gradedAttemptIds = sql`(select app_private.graded_attempt_ids())`;

/**
 * One go at an exam. Users can read these tables, apart from the answer keys, and never write them:
 * our server does, after checking the time and the state of the attempt.
 */
export const examAttempts = pgTable(
  "exam_attempts",
  {
    id: primaryId(),
    examId: uuid("exam_id")
      .notNull()
      .references(() => exams.id, { onDelete: "cascade" }),
    assignmentId: uuid("assignment_id").notNull(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => studentProfiles.id, { onDelete: "cascade" }),
    /** Counts from 1 within the assignment. */
    number: smallint("number").notNull(),
    status: attemptStatus("status").notNull().default("in_progress"),
    settings: jsonb("settings").$type<AttemptSettings>().notNull(),
    maxScore: score("max_score").notNull(),
    startedAt: time("started_at").notNull(),
    /** Null when nothing limits the time. */
    deadlineAt: time("deadline_at"),
    submittedAt: time("submitted_at"),
    resultsReleasedAt: time("results_released_at"),
    releaseOnSubmit: boolean("release_on_submit").notNull(),
    /** Limits how often answers can be saved. */
    saveWindowStartedAt: time("save_window_started_at").notNull(),
    saveCount: integer("save_count").notNull().default(0),
    ...timestamps(),
  },
  (table) => [
    unique("exam_attempts_assignment_id_number_unique").on(table.assignmentId, table.number),
    // Starting twice at the same moment cannot give a student two attempts.
    uniqueIndex("exam_attempts_one_in_progress")
      .on(table.assignmentId)
      .where(sql`${table.status} = 'in_progress'`),
    index("exam_attempts_exam_id_index").on(table.examId),
    index("exam_attempts_student_id_index").on(table.studentId),
    foreignKey({
      name: "exam_attempts_assignment_fk",
      columns: [table.assignmentId, table.examId, table.studentId],
      foreignColumns: [examAssignments.id, examAssignments.examId, examAssignments.studentId],
    }),
    check(
      "exam_attempts_submitted_check",
      sql`(${table.status} = 'submitted') = (${table.submittedAt} is not null) and (${table.resultsReleasedAt} is null or ${table.status} = 'submitted')`,
    ),
    pgPolicy("exam_attempts_select", {
      for: "select",
      to: authenticatedRole,
      using: sql`${table.studentId} in ${managedStudentIds} or ${table.id} in ${gradedAttemptIds}`,
    }),
  ],
);

/** The questions of one attempt, copied when it started. A trigger refuses every change. */
export const examAttemptQuestions = pgTable(
  "exam_attempt_questions",
  {
    id: primaryId(),
    attemptId: uuid("attempt_id")
      .notNull()
      .references(() => examAttempts.id, { onDelete: "cascade" }),
    /** Where it was copied from, for reports. */
    questionId: uuid("question_id").notNull(),
    questionVersion: integer("question_version").notNull(),
    position: smallint("position").notNull(),
    sectionTitle: text("section_title"),
    maxScore: score("max_score").notNull(),
    content: jsonb("content").$type<QuestionContent>().notNull(),
    /** Users have no right to read this column. Our server releases it. */
    answerKey: jsonb("answer_key").$type<AnswerKey>().notNull(),
    contentImageIds: uuid("content_image_ids").array().notNull(),
    /** Pictures that only the answer key uses. */
    answerImageIds: uuid("answer_image_ids").array().notNull(),
    ...timestamps(),
  },
  (table) => [
    unique("exam_attempt_questions_attempt_id_position_unique").on(table.attemptId, table.position),
    unique("exam_attempt_questions_id_attempt_id_unique").on(table.id, table.attemptId),
    index("exam_attempt_questions_question_id_index").on(table.questionId),
    pgPolicy("exam_attempt_questions_select", {
      for: "select",
      to: authenticatedRole,
      using: sql`${table.attemptId} in (select id from exam_attempts)`,
    }),
  ],
);

/** The newest answer to each question. `sequence` stops a late request from undoing a newer one. */
export const examAnswers = pgTable(
  "exam_answers",
  {
    id: primaryId(),
    attemptId: uuid("attempt_id").notNull(),
    attemptQuestionId: uuid("attempt_question_id").notNull().unique(),
    answer: jsonb("answer").$type<StudentAnswer>(),
    markedForReview: boolean("marked_for_review").notNull(),
    sequence: integer("sequence").notNull(),
    ...timestamps(),
  },
  (table) => [
    index("exam_answers_attempt_id_index").on(table.attemptId),
    foreignKey({
      name: "exam_answers_question_fk",
      columns: [table.attemptQuestionId, table.attemptId],
      foreignColumns: [examAttemptQuestions.id, examAttemptQuestions.attemptId],
    }).onDelete("cascade"),
    check("exam_answers_sequence_check", sql`${table.sequence} > 0`),
    pgPolicy("exam_answers_select", {
      for: "select",
      to: authenticatedRole,
      using: sql`${table.attemptId} in (select id from exam_attempts)`,
    }),
  ],
);

/** The same for its author, and for the student's side once it has been released. */
const visibleResultIds = sql`(select app_private.graded_attempt_ids() union select app_private.released_attempt_ids())`;

/** One per submitted attempt. The score is empty until every answer is graded. */
export const examResults = pgTable(
  "exam_results",
  {
    id: primaryId(),
    attemptId: uuid("attempt_id")
      .notNull()
      .unique()
      .references(() => examAttempts.id, { onDelete: "cascade" }),
    score: score("score"),
    maxScore: score("max_score").notNull(),
    /** Null without a pass mark, or before the score is final. */
    passed: boolean("passed"),
    /** How many answers wait for a person. */
    pendingCount: smallint("pending_count").notNull(),
    /** What the author of the exam writes to the child about this attempt as a whole. */
    note: text("note"),
    ...timestamps(),
  },
  (table) => [
    check("exam_results_note_check", isTrimmed(table.note, 1000)),
    check(
      "exam_results_final_check",
      sql`(${table.pendingCount} = 0) = (${table.score} is not null)`,
    ),
    pgPolicy("exam_results_select", {
      for: "select",
      to: authenticatedRole,
      using: sql`${table.attemptId} in ${visibleResultIds}`,
    }),
  ],
);

export const gradingOutcome = pgEnum("grading_outcome", [
  "correct",
  "partial",
  "incorrect",
  "unanswered",
  "pending",
]);
export const gradingMethod = pgEnum("grading_method", ["automatic", "teacher"]);

/** The grade of one answer, and who or what gave it. A reading passage has one for each question. */
export const gradingRecords = pgTable(
  "grading_records",
  {
    id: primaryId(),
    attemptId: uuid("attempt_id").notNull(),
    attemptQuestionId: uuid("attempt_question_id").notNull(),
    /** Which question of a reading passage. */
    partId: text("part_id"),
    maxScore: score("max_score").notNull(),
    score: score("score"),
    outcome: gradingOutcome("outcome").notNull(),
    method: gradingMethod("method").notNull(),
    graderId: uuid("grader_id").references(() => profiles.id, { onDelete: "set null" }),
    comment: text("comment"),
    ...timestamps(),
  },
  (table) => [
    unique("grading_records_attempt_question_id_part_id_unique")
      .on(table.attemptQuestionId, table.partId)
      .nullsNotDistinct(),
    index("grading_records_attempt_id_index").on(table.attemptId),
    index("grading_records_grader_id_index").on(table.graderId),
    foreignKey({
      name: "grading_records_question_fk",
      columns: [table.attemptQuestionId, table.attemptId],
      foreignColumns: [examAttemptQuestions.id, examAttemptQuestions.attemptId],
    }).onDelete("cascade"),
    check("grading_records_score_check", sql`${table.score} between 0 and ${table.maxScore}`),
    check(
      "grading_records_pending_check",
      sql`(${table.outcome} = 'pending') = (${table.score} is null)`,
    ),
    check("grading_records_comment_check", isTrimmed(table.comment, 2000)),
    pgPolicy("grading_records_select", {
      for: "select",
      to: authenticatedRole,
      using: sql`${table.attemptId} in ${visibleResultIds}`,
    }),
  ],
);
