import type { AnswerKey, QuestionContent } from "@studyflow/question-schema";
import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { authenticatedRole, authUid } from "drizzle-orm/supabase";
import { isTrimmed, primaryId, timestamps } from "./columns.ts";
import { curricula, grades, subjects, subtopics, topics } from "./curriculum.ts";
import { profiles } from "./identity.ts";
import { hiddenInStudentMode } from "./student-mode-policies.ts";

export const questionType = pgEnum("question_type", [
  "single_choice",
  "multiple_choice",
  "true_false",
  "fill_blank",
  "numeric",
  "matching",
  "ordering",
  "short_answer",
  "essay",
  "reading",
]);
export const questionDifficulty = pgEnum("question_difficulty", ["easy", "medium", "hard"]);
export const questionStatus = pgEnum("question_status", [
  "draft",
  "pending_review",
  "published",
  "archived",
]);

/**
 * A question in someone's bank: what it is about, and its state. What it says is in
 * `question_versions`. Only the person who created it can see it, and students never can: an exam
 * gives them a copy without the answer key.
 */
export const questions = pgTable(
  "questions",
  {
    id: primaryId(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    updatedBy: uuid("updated_by").references(() => profiles.id, { onDelete: "set null" }),
    type: questionType("type").notNull(),
    status: questionStatus("status").notNull().default("draft"),
    difficulty: questionDifficulty("difficulty").notNull(),
    subjectId: uuid("subject_id")
      .notNull()
      .references(() => subjects.id),
    gradeId: uuid("grade_id")
      .notNull()
      .references(() => grades.id),
    curriculumId: uuid("curriculum_id"),
    topicId: uuid("topic_id"),
    subtopicId: uuid("subtopic_id"),
    /** Where it comes from, such as a book and page. */
    source: text("source"),
    /** The newest version, published or not. */
    latestVersion: integer("latest_version").notNull().default(1),
    /** The version that new exams use. */
    publishedVersion: integer("published_version"),
    /** The newest version's words, without case or accents. */
    searchText: text("search_text").notNull(),
    ...timestamps(),
  },
  (table) => [
    unique("questions_id_created_by_unique").on(table.id, table.createdBy),
    index("questions_created_by_updated_at_index").on(table.createdBy, table.updatedAt),
    index("questions_subject_id_index").on(table.subjectId),
    index("questions_grade_id_index").on(table.gradeId),
    index("questions_curriculum_id_index").on(table.curriculumId),
    index("questions_topic_id_index").on(table.topicId),
    index("questions_subtopic_id_index").on(table.subtopicId),
    // Each level has to belong to the one above it.
    foreignKey({
      name: "questions_curriculum_fk",
      columns: [table.curriculumId, table.subjectId, table.gradeId],
      foreignColumns: [curricula.id, curricula.subjectId, curricula.gradeId],
    }),
    foreignKey({
      name: "questions_topic_fk",
      columns: [table.topicId, table.curriculumId],
      foreignColumns: [topics.id, topics.curriculumId],
    }),
    foreignKey({
      name: "questions_subtopic_fk",
      columns: [table.subtopicId, table.topicId],
      foreignColumns: [subtopics.id, subtopics.topicId],
    }),
    foreignKey({
      name: "questions_published_version_fk",
      columns: [table.id, table.publishedVersion],
      foreignColumns: [questionVersions.questionId, questionVersions.version],
    }),
    // A foreign key with an empty column is not checked, so these close the gap.
    check(
      "questions_classification_check",
      sql`(${table.topicId} is null or ${table.curriculumId} is not null) and (${table.subtopicId} is null or ${table.topicId} is not null)`,
    ),
    check("questions_source_check", isTrimmed(table.source, 200)),
    check(
      "questions_published_check",
      sql`case when ${table.status} = 'published' then ${table.publishedVersion} is not null when ${table.status} in ('draft', 'pending_review') then ${table.publishedVersion} is null else true end`,
    ),
    pgPolicy("questions_select_own", {
      for: "select",
      to: authenticatedRole,
      using: sql`${table.createdBy} = ${authUid}`,
    }),
    // Foreign keys ignore policies, so these check that the person can see what they refer to.
    pgPolicy("questions_insert_own", {
      for: "insert",
      to: authenticatedRole,
      withCheck: sql`${table.createdBy} = ${authUid} and ${table.updatedBy} = ${authUid} and ${table.subjectId} in (select id from subjects) and (${table.curriculumId} is null or ${table.curriculumId} in (select id from curricula))`,
    }),
    pgPolicy("questions_update_own", {
      for: "update",
      to: authenticatedRole,
      using: sql`${table.createdBy} = ${authUid}`,
      withCheck: sql`${table.createdBy} = ${authUid} and ${table.updatedBy} = ${authUid} and ${table.subjectId} in (select id from subjects) and (${table.curriculumId} is null or ${table.curriculumId} in (select id from curricula))`,
    }),
    // One that was ever published is archived instead: exams may refer to it.
    pgPolicy("questions_delete_own", {
      for: "delete",
      to: authenticatedRole,
      using: sql`${table.createdBy} = ${authUid} and ${table.publishedVersion} is null`,
    }),
    hiddenInStudentMode("questions"),
  ],
);

/**
 * What a question says. Once `published_at` is set, a trigger refuses every change, whoever makes
 * it. A question has at most one version that is not published: its draft.
 */
export const questionVersions = pgTable(
  "question_versions",
  {
    id: primaryId(),
    questionId: uuid("question_id")
      .notNull()
      .references((): AnyPgColumn => questions.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    /** What a student may see. */
    content: jsonb("content").$type<QuestionContent>().notNull(),
    /** The answers, grading rules and explanation. Never sent to a student before results are. */
    answerKey: jsonb("answer_key").$type<AnswerKey>().notNull(),
    score: numeric("score", { precision: 7, scale: 2, mode: "number" }).notNull(),
    estimatedSeconds: integer("estimated_seconds"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    ...timestamps(),
  },
  (table) => [
    unique("question_versions_question_id_version_unique").on(table.questionId, table.version),
    uniqueIndex("question_versions_one_draft")
      .on(table.questionId)
      .where(sql`${table.publishedAt} is null`),
    check("question_versions_version_check", sql`${table.version} > 0`),
    check("question_versions_score_check", sql`${table.score} > 0`),
    check("question_versions_estimated_seconds_check", sql`${table.estimatedSeconds} > 0`),
    pgPolicy("question_versions_select_own", {
      for: "select",
      to: authenticatedRole,
      using: sql`${table.questionId} in (select id from questions where created_by = ${authUid})`,
    }),
    pgPolicy("question_versions_insert_own", {
      for: "insert",
      to: authenticatedRole,
      withCheck: sql`${table.publishedAt} is null and ${table.questionId} in (select id from questions where created_by = ${authUid})`,
    }),
    pgPolicy("question_versions_update_own", {
      for: "update",
      to: authenticatedRole,
      using: sql`${table.publishedAt} is null and ${table.questionId} in (select id from questions where created_by = ${authUid})`,
      withCheck: sql`${table.questionId} in (select id from questions where created_by = ${authUid})`,
    }),
    pgPolicy("question_versions_delete_own", {
      for: "delete",
      to: authenticatedRole,
      using: sql`${table.publishedAt} is null and ${table.questionId} in (select id from questions where created_by = ${authUid})`,
    }),
    hiddenInStudentMode("question_versions"),
  ],
);

/** A person's own labels. */
export const questionTags = pgTable(
  "question_tags",
  {
    id: primaryId(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    ...timestamps(),
  },
  (table) => [
    unique("question_tags_owner_id_name_unique").on(table.ownerId, table.name),
    unique("question_tags_id_owner_id_unique").on(table.id, table.ownerId),
    check(
      "question_tags_name_check",
      sql`${isTrimmed(table.name, 40)} and ${table.name} = lower(${table.name})`,
    ),
    pgPolicy("question_tags_own", {
      for: "all",
      to: authenticatedRole,
      using: sql`${table.ownerId} = ${authUid}`,
      withCheck: sql`${table.ownerId} = ${authUid}`,
    }),
    hiddenInStudentMode("question_tags"),
  ],
);

/** The foreign keys allow only a question and a tag of the same person. */
export const questionTagRelations = pgTable(
  "question_tag_relations",
  {
    id: primaryId(),
    questionId: uuid("question_id").notNull(),
    tagId: uuid("tag_id").notNull(),
    ownerId: uuid("owner_id").notNull(),
    ...timestamps(),
  },
  (table) => [
    unique("question_tag_relations_question_id_tag_id_unique").on(table.questionId, table.tagId),
    index("question_tag_relations_tag_id_index").on(table.tagId),
    foreignKey({
      name: "question_tag_relations_question_fk",
      columns: [table.questionId, table.ownerId],
      foreignColumns: [questions.id, questions.createdBy],
    }).onDelete("cascade"),
    foreignKey({
      name: "question_tag_relations_tag_fk",
      columns: [table.tagId, table.ownerId],
      foreignColumns: [questionTags.id, questionTags.ownerId],
    }).onDelete("cascade"),
    pgPolicy("question_tag_relations_own", {
      for: "all",
      to: authenticatedRole,
      using: sql`${table.ownerId} = ${authUid}`,
      withCheck: sql`${table.ownerId} = ${authUid}`,
    }),
    hiddenInStudentMode("question_tag_relations"),
  ],
);

/**
 * A picture for questions. The file is in object storage under `storage_key`; content refers to the
 * id. It belongs to a person rather than to one question, because a copied question shares it.
 */
export const questionAssets = pgTable(
  "question_assets",
  {
    id: primaryId(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    storageKey: text("storage_key").notNull().unique(),
    mimeType: text("mime_type").notNull(),
    byteSize: integer("byte_size").notNull(),
    ...timestamps(),
  },
  (table) => [
    index("question_assets_owner_id_index").on(table.ownerId),
    check(
      "question_assets_mime_type_check",
      sql`${table.mimeType} in ('image/png', 'image/jpeg', 'image/webp')`,
    ),
    check("question_assets_byte_size_check", sql`${table.byteSize} > 0`),
    pgPolicy("question_assets_select_own", {
      for: "select",
      to: authenticatedRole,
      using: sql`${table.ownerId} = ${authUid}`,
    }),
    pgPolicy("question_assets_insert_own", {
      for: "insert",
      to: authenticatedRole,
      withCheck: sql`${table.ownerId} = ${authUid}`,
    }),
    hiddenInStudentMode("question_assets"),
  ],
);
