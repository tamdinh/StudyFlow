import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  jsonb,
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
import { authenticatedRole, authUid, authUsers } from "drizzle-orm/supabase";
import { isTrimmed, primaryId, timestamps } from "./columns.ts";
import { hiddenInStudentMode, unchangeableInStudentMode } from "./student-mode-policies.ts";

/**
 * What people say they are when they register. It decides which pages they see and never gives
 * access to anyone's data: that comes only from family membership and other relationships.
 */
export const accountRole = pgEnum("account_role", ["parent", "teacher", "student"]);

export const familyRole = pgEnum("family_role", ["owner", "parent"]);

/** Families the current user belongs to. A SECURITY DEFINER function, so policies do not recurse. */
const currentFamilyIds = sql`(select app_private.current_family_ids())`;
/** The current user and the people they deal with: other adults of a family, a child's teachers. */
const visibleProfileIds = sql`(select app_private.visible_profile_ids())`;
/** Students that a teacher may see. None since the platform is for families only. */
export const taughtStudentIds = sql`(select app_private.taught_student_ids())`;
/** Students the current user is responsible for: their own profile and their families' children. */
export const managedStudentIds = sql`(select app_private.managed_student_ids())`;

/** One per Supabase Auth user, created by a trigger on `auth.users`. */
export const profiles = pgTable(
  "profiles",
  {
    id: uuid("id").primaryKey(),
    displayName: text("display_name").notNull(),
    roles: accountRole("roles").array().notNull(),
    ...timestamps(),
  },
  (table) => [
    foreignKey({ columns: [table.id], foreignColumns: [authUsers.id] }).onDelete("cascade"),
    check("profiles_display_name_check", isTrimmed(table.displayName, 80)),
    // A student account is only that. A parent may also be a teacher.
    check(
      "profiles_roles_check",
      sql`${table.roles} in ('{student}', '{parent}', '{teacher}', '{parent,teacher}')`,
    ),
    pgPolicy("profiles_select_visible", {
      for: "select",
      to: authenticatedRole,
      using: sql`${table.id} in ${visibleProfileIds}`,
    }),
    pgPolicy("profiles_update_own", {
      for: "update",
      to: authenticatedRole,
      using: sql`${table.id} = ${authUid}`,
      withCheck: sql`${table.id} = ${authUid}`,
    }),
    ...unchangeableInStudentMode("profiles"),
  ],
);

/** The ownership boundary for children. A trigger makes the user who creates one its owner. */
export const families = pgTable(
  "families",
  {
    id: primaryId(),
    name: text("name").notNull(),
    ...timestamps(),
  },
  (table) => [
    check("families_name_check", isTrimmed(table.name, 100)),
    // The second part lets a student who has a login see the family they joined.
    pgPolicy("families_select_member", {
      for: "select",
      to: authenticatedRole,
      using: sql`${table.id} in ${currentFamilyIds} or ${table.id} = (select app_private.own_student_family_id())`,
    }),
    pgPolicy("families_insert", {
      for: "insert",
      to: authenticatedRole,
      withCheck: sql`${authUid} is not null`,
    }),
    ...unchangeableInStudentMode("families"),
  ],
);

/** The adults of a family. Children are in `student_profiles`. */
export const familyMembers = pgTable(
  "family_members",
  {
    id: primaryId(),
    familyId: uuid("family_id")
      .notNull()
      .references(() => families.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    role: familyRole("role").notNull(),
    ...timestamps(),
  },
  (table) => [
    unique("family_members_family_id_user_id_unique").on(table.familyId, table.userId),
    index("family_members_user_id_index").on(table.userId),
    // A user owns at most one family, so adding two children at once cannot create two.
    uniqueIndex("family_members_one_owned_family")
      .on(table.userId)
      .where(sql`${table.role} = 'owner'`),
    pgPolicy("family_members_select_member", {
      for: "select",
      to: authenticatedRole,
      using: sql`${table.familyId} in ${currentFamilyIds}`,
    }),
    // A parent can leave, and the owner can remove them. The owner stays, so that a family with
    // children always has an adult.
    pgPolicy("family_members_delete", {
      for: "delete",
      to: authenticatedRole,
      using: sql`${table.role} = 'parent' and (${table.userId} = ${authUid} or ${table.familyId} = (select app_private.owned_family_id()))`,
    }),
    ...unchangeableInStudentMode("family_members"),
  ],
);

/**
 * A learner. Managed by a family, linked to a login (`user_id`), or both. A child without an email
 * address has only a family, and learns from a parent's account.
 */
export const studentProfiles = pgTable(
  "student_profiles",
  {
    id: primaryId(),
    familyId: uuid("family_id").references(() => families.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .unique()
      .references(() => profiles.id, { onDelete: "set null" }),
    displayName: text("display_name").notNull(),
    gradeLevel: smallint("grade_level"),
    ...timestamps(),
  },
  (table) => [
    index("student_profiles_family_id_index").on(table.familyId),
    check(
      "student_profiles_owner_check",
      sql`${table.familyId} is not null or ${table.userId} is not null`,
    ),
    check("student_profiles_display_name_check", isTrimmed(table.displayName, 80)),
    check("student_profiles_grade_level_check", sql`${table.gradeLevel} between 1 and 12`),
    pgPolicy("student_profiles_select", {
      for: "select",
      to: authenticatedRole,
      using: sql`${table.userId} = ${authUid} or ${table.familyId} in ${currentFamilyIds} or ${table.id} in ${taughtStudentIds}`,
    }),
    pgPolicy("student_profiles_insert_family", {
      for: "insert",
      to: authenticatedRole,
      withCheck: sql`${table.userId} is null and ${table.familyId} in ${currentFamilyIds}`,
    }),
    pgPolicy("student_profiles_update", {
      for: "update",
      to: authenticatedRole,
      using: sql`${table.userId} = ${authUid} or ${table.familyId} in ${currentFamilyIds}`,
      withCheck: sql`${table.userId} = ${authUid} or ${table.familyId} in ${currentFamilyIds}`,
    }),
    // A student who has a login owns their profile, so the family cannot delete it.
    pgPolicy("student_profiles_delete_family", {
      for: "delete",
      to: authenticatedRole,
      using: sql`${table.userId} is null and ${table.familyId} in ${currentFamilyIds}`,
    }),
    ...unchangeableInStudentMode("student_profiles"),
  ],
);

/**
 * A teacher and a student whose side accepted their invitation. Not used since the platform is for
 * families only: a link gives no access, and the application never reads or writes one. This table,
 * the two below and the role stay because removing them would delete data.
 */
export const teacherStudentRelationships = pgTable(
  "teacher_student_relationships",
  {
    id: primaryId(),
    teacherId: uuid("teacher_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => studentProfiles.id, { onDelete: "cascade" }),
    ...timestamps(),
  },
  (table) => [
    unique("teacher_student_relationships_teacher_id_student_id_unique").on(
      table.teacherId,
      table.studentId,
    ),
    index("teacher_student_relationships_student_id_index").on(table.studentId),
    pgPolicy("teacher_student_relationships_select", {
      for: "select",
      to: authenticatedRole,
      using: sql`${table.teacherId} = ${authUid} or ${table.studentId} in ${managedStudentIds}`,
    }),
    pgPolicy("teacher_student_relationships_delete", {
      for: "delete",
      to: authenticatedRole,
      using: sql`${table.teacherId} = ${authUid} or ${table.studentId} in ${managedStudentIds}`,
    }),
    ...unchangeableInStudentMode("teacher_student_relationships"),
  ],
);

/** A teacher's group, such as a class. Not used, see above. */
export const learningGroups = pgTable(
  "learning_groups",
  {
    id: primaryId(),
    teacherId: uuid("teacher_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    ...timestamps(),
  },
  (table) => [
    unique("learning_groups_id_teacher_id_unique").on(table.id, table.teacherId),
    index("learning_groups_teacher_id_index").on(table.teacherId),
    check("learning_groups_name_check", isTrimmed(table.name, 80)),
    pgPolicy("learning_groups_teacher", {
      for: "all",
      to: authenticatedRole,
      using: sql`${table.teacherId} = ${authUid}`,
      withCheck: sql`${table.teacherId} = ${authUid}`,
    }),
    ...unchangeableInStudentMode("learning_groups"),
  ],
);

/**
 * The students of a group. Not used, see above. The foreign keys allow only the group's own teacher, and only students
 * linked to that teacher; ending the link also takes the student out of the group.
 */
export const groupMembers = pgTable(
  "group_members",
  {
    id: primaryId(),
    groupId: uuid("group_id").notNull(),
    teacherId: uuid("teacher_id").notNull(),
    studentId: uuid("student_id").notNull(),
    ...timestamps(),
  },
  (table) => [
    unique("group_members_group_id_student_id_unique").on(table.groupId, table.studentId),
    index("group_members_teacher_id_student_id_index").on(table.teacherId, table.studentId),
    foreignKey({
      name: "group_members_group_fk",
      columns: [table.groupId, table.teacherId],
      foreignColumns: [learningGroups.id, learningGroups.teacherId],
    }).onDelete("cascade"),
    foreignKey({
      name: "group_members_relationship_fk",
      columns: [table.teacherId, table.studentId],
      foreignColumns: [
        teacherStudentRelationships.teacherId,
        teacherStudentRelationships.studentId,
      ],
    }).onDelete("cascade"),
    pgPolicy("group_members_teacher", {
      for: "all",
      to: authenticatedRole,
      using: sql`${table.teacherId} = ${authUid}`,
      withCheck: sql`${table.teacherId} = ${authUid}`,
    }),
    ...unchangeableInStudentMode("group_members"),
  ],
);

export const invitationKind = pgEnum("invitation_kind", [
  "family_parent",
  "family_student",
  "teacher",
]);

/**
 * A link that someone sends to the person they invite. Only a hash of its token is stored. It works
 * once, because it can open children's data. Links of the kind `teacher` no longer work.
 */
export const invitations = pgTable(
  "invitations",
  {
    id: primaryId(),
    kind: invitationKind("kind").notNull(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    familyId: uuid("family_id").references(() => families.id, { onDelete: "cascade" }),
    /** Only in a teacher's invitation. */
    groupId: uuid("group_id"),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ...timestamps(),
  },
  (table) => [
    index("invitations_created_by_index").on(table.createdBy),
    index("invitations_family_id_index").on(table.familyId),
    index("invitations_group_id_index").on(table.groupId),
    foreignKey({
      name: "invitations_group_fk",
      columns: [table.groupId, table.createdBy],
      foreignColumns: [learningGroups.id, learningGroups.teacherId],
    }).onDelete("cascade"),
    check(
      "invitations_target_check",
      sql`case when ${table.kind} = 'teacher' then ${table.familyId} is null else ${table.familyId} is not null and ${table.groupId} is null end`,
    ),
    pgPolicy("invitations_select", {
      for: "select",
      to: authenticatedRole,
      using: sql`${table.createdBy} = ${authUid} or ${table.familyId} in ${currentFamilyIds}`,
    }),
    pgPolicy("invitations_insert", {
      for: "insert",
      to: authenticatedRole,
      withCheck: sql`${table.createdBy} = ${authUid} and (${table.familyId} is null or ${table.familyId} in ${currentFamilyIds})`,
    }),
    pgPolicy("invitations_delete", {
      for: "delete",
      to: authenticatedRole,
      using: sql`${table.createdBy} = ${authUid} or ${table.familyId} in ${currentFamilyIds}`,
    }),
    hiddenInStudentMode("invitations"),
  ],
);

/**
 * Sensitive changes, written by triggers so that no writer can skip it. Append-only, so it has no
 * `updated_at`. It has no policies or grants: users cannot read it. It names the columns that
 * changed and never their values, and has no foreign keys, so entries outlive what they describe.
 */
export const auditLog = pgTable(
  "audit_log",
  {
    id: primaryId(),
    /** Null when the system, rather than a signed-in user, made the change. */
    actorId: uuid("actor_id"),
    action: text("action").notNull(),
    tableName: text("table_name").notNull(),
    recordId: uuid("record_id").notNull(),
    changedColumns: jsonb("changed_columns").$type<string[]>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("audit_log_table_name_record_id_index").on(table.tableName, table.recordId)],
).enableRLS();
