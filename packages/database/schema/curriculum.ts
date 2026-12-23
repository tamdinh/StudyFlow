import { sql } from "drizzle-orm";
import { check, index, pgPolicy, pgTable, smallint, text, unique, uuid } from "drizzle-orm/pg-core";
import { authenticatedRole, authUid } from "drizzle-orm/supabase";
import { isTrimmed, primaryId, timestamps } from "./columns.ts";
import { profiles } from "./identity.ts";
import { unchangeableInStudentMode } from "./student-mode-policies.ts";

/**
 * Subject and grade -> curriculum -> topic -> subtopic. Rows without an owner are shared: migrations
 * add them, everyone can use them and nobody can change them. Everything else belongs to the person
 * who made it, and only they see it.
 */

const ownerId = () => uuid("owner_id").references(() => profiles.id, { onDelete: "cascade" });

export const subjects = pgTable(
  "subjects",
  {
    id: primaryId(),
    ownerId: ownerId(),
    name: text("name").notNull(),
    ...timestamps(),
  },
  (table) => [
    unique("subjects_owner_id_name_unique").on(table.ownerId, table.name).nullsNotDistinct(),
    check("subjects_name_check", isTrimmed(table.name, 80)),
    pgPolicy("subjects_select", {
      for: "select",
      to: authenticatedRole,
      using: sql`${table.ownerId} is null or ${table.ownerId} = ${authUid}`,
    }),
    pgPolicy("subjects_insert_own", {
      for: "insert",
      to: authenticatedRole,
      withCheck: sql`${table.ownerId} = ${authUid}`,
    }),
    pgPolicy("subjects_update_own", {
      for: "update",
      to: authenticatedRole,
      using: sql`${table.ownerId} = ${authUid}`,
      withCheck: sql`${table.ownerId} = ${authUid}`,
    }),
    pgPolicy("subjects_delete_own", {
      for: "delete",
      to: authenticatedRole,
      using: sql`${table.ownerId} = ${authUid}`,
    }),
    ...unchangeableInStudentMode("subjects"),
  ],
);

/** Shared by everyone. `level` orders them, and matches `student_profiles.grade_level`. */
export const grades = pgTable(
  "grades",
  {
    id: primaryId(),
    level: smallint("level").notNull().unique(),
    name: text("name").notNull().unique(),
    ...timestamps(),
  },
  (table) => [
    check("grades_name_check", isTrimmed(table.name, 80)),
    pgPolicy("grades_select", { for: "select", to: authenticatedRole, using: sql`true` }),
  ],
);

export const curricula = pgTable(
  "curricula",
  {
    id: primaryId(),
    ownerId: ownerId(),
    subjectId: uuid("subject_id")
      .notNull()
      .references(() => subjects.id),
    gradeId: uuid("grade_id")
      .notNull()
      .references(() => grades.id),
    name: text("name").notNull(),
    ...timestamps(),
  },
  (table) => [
    unique("curricula_owner_id_subject_id_grade_id_name_unique")
      .on(table.ownerId, table.subjectId, table.gradeId, table.name)
      .nullsNotDistinct(),
    // Lets a question's foreign key prove that its curriculum is for the same subject and grade.
    unique("curricula_id_subject_id_grade_id_unique").on(table.id, table.subjectId, table.gradeId),
    index("curricula_subject_id_index").on(table.subjectId),
    index("curricula_grade_id_index").on(table.gradeId),
    check("curricula_name_check", isTrimmed(table.name, 80)),
    pgPolicy("curricula_select", {
      for: "select",
      to: authenticatedRole,
      using: sql`${table.ownerId} is null or ${table.ownerId} = ${authUid}`,
    }),
    pgPolicy("curricula_insert_own", {
      for: "insert",
      to: authenticatedRole,
      withCheck: sql`${table.ownerId} = ${authUid} and ${table.subjectId} in (select id from subjects)`,
    }),
    pgPolicy("curricula_update_own", {
      for: "update",
      to: authenticatedRole,
      using: sql`${table.ownerId} = ${authUid}`,
      withCheck: sql`${table.ownerId} = ${authUid}`,
    }),
    pgPolicy("curricula_delete_own", {
      for: "delete",
      to: authenticatedRole,
      using: sql`${table.ownerId} = ${authUid}`,
    }),
    ...unchangeableInStudentMode("curricula"),
  ],
);

const ownCurriculumIds = sql`(select id from curricula where owner_id = ${authUid})`;

export const topics = pgTable(
  "topics",
  {
    id: primaryId(),
    curriculumId: uuid("curriculum_id")
      .notNull()
      .references(() => curricula.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    position: smallint("position").notNull(),
    ...timestamps(),
  },
  (table) => [
    unique("topics_curriculum_id_name_unique").on(table.curriculumId, table.name),
    unique("topics_id_curriculum_id_unique").on(table.id, table.curriculumId),
    check("topics_name_check", isTrimmed(table.name, 80)),
    // The policies of `curricula` decide which ones this finds.
    pgPolicy("topics_select", {
      for: "select",
      to: authenticatedRole,
      using: sql`${table.curriculumId} in (select id from curricula)`,
    }),
    pgPolicy("topics_insert_own", {
      for: "insert",
      to: authenticatedRole,
      withCheck: sql`${table.curriculumId} in ${ownCurriculumIds}`,
    }),
    pgPolicy("topics_update_own", {
      for: "update",
      to: authenticatedRole,
      using: sql`${table.curriculumId} in ${ownCurriculumIds}`,
      withCheck: sql`${table.curriculumId} in ${ownCurriculumIds}`,
    }),
    pgPolicy("topics_delete_own", {
      for: "delete",
      to: authenticatedRole,
      using: sql`${table.curriculumId} in ${ownCurriculumIds}`,
    }),
    ...unchangeableInStudentMode("topics"),
  ],
);

const ownTopicIds = sql`(select id from topics where curriculum_id in ${ownCurriculumIds})`;

export const subtopics = pgTable(
  "subtopics",
  {
    id: primaryId(),
    topicId: uuid("topic_id")
      .notNull()
      .references(() => topics.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    position: smallint("position").notNull(),
    ...timestamps(),
  },
  (table) => [
    unique("subtopics_topic_id_name_unique").on(table.topicId, table.name),
    unique("subtopics_id_topic_id_unique").on(table.id, table.topicId),
    check("subtopics_name_check", isTrimmed(table.name, 80)),
    pgPolicy("subtopics_select", {
      for: "select",
      to: authenticatedRole,
      using: sql`${table.topicId} in (select id from topics)`,
    }),
    pgPolicy("subtopics_insert_own", {
      for: "insert",
      to: authenticatedRole,
      withCheck: sql`${table.topicId} in ${ownTopicIds}`,
    }),
    pgPolicy("subtopics_update_own", {
      for: "update",
      to: authenticatedRole,
      using: sql`${table.topicId} in ${ownTopicIds}`,
      withCheck: sql`${table.topicId} in ${ownTopicIds}`,
    }),
    pgPolicy("subtopics_delete_own", {
      for: "delete",
      to: authenticatedRole,
      using: sql`${table.topicId} in ${ownTopicIds}`,
    }),
    ...unchangeableInStudentMode("subtopics"),
  ],
);
