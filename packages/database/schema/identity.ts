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
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { authenticatedRole, authUid, authUsers } from "drizzle-orm/supabase";
import { primaryId, timestamps } from "./columns.ts";

/**
 * What people say they are when they register. It decides which pages they see and never gives
 * access to anyone's data: that comes only from family membership and other relationships.
 */
export const accountRole = pgEnum("account_role", ["parent", "teacher", "student"]);

export const familyRole = pgEnum("family_role", ["owner", "parent"]);

/** Not empty, not too long, and without spaces around it. */
const isTrimmed = (column: AnyPgColumn, maxLength: number) =>
  sql`char_length(${column}) between 1 and ${sql.raw(String(maxLength))} and ${column} = btrim(${column})`;

/** Families the current user belongs to. A SECURITY DEFINER function, so policies do not recurse. */
const currentFamilyIds = sql`(select app_private.current_family_ids())`;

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
    pgPolicy("profiles_select_own", {
      for: "select",
      to: authenticatedRole,
      using: sql`${table.id} = ${authUid}`,
    }),
    pgPolicy("profiles_update_own", {
      for: "update",
      to: authenticatedRole,
      using: sql`${table.id} = ${authUid}`,
      withCheck: sql`${table.id} = ${authUid}`,
    }),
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
    pgPolicy("families_select_member", {
      for: "select",
      to: authenticatedRole,
      using: sql`${table.id} in ${currentFamilyIds}`,
    }),
    pgPolicy("families_insert", {
      for: "insert",
      to: authenticatedRole,
      withCheck: sql`${authUid} is not null`,
    }),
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
      using: sql`${table.userId} = ${authUid} or ${table.familyId} in ${currentFamilyIds}`,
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
