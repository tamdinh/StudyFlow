import { sql } from "drizzle-orm";
import { index, pgPolicy, pgTable, uuid } from "drizzle-orm/pg-core";
import { authenticatedRole, authUid } from "drizzle-orm/supabase";
import { primaryId, timestamps } from "./columns.ts";
import { managedStudentIds, profiles, studentProfiles } from "./identity.ts";

/** True once a parent has handed the device to a child. Policies use it to hide the parent's data. */
export const inStudentMode = sql`(select app_private.in_student_mode())`;

/**
 * Logins that a parent has handed to a child who has none. A row locks that one login (Supabase's
 * `session_id`) for good: nobody can delete it, and the parent gets out by entering their password,
 * which starts a new login. The parent's other devices are not affected.
 */
export const studentSessions = pgTable(
  "student_sessions",
  {
    id: primaryId(),
    sessionId: uuid("session_id").notNull().unique(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    /** Null when the child was deleted meanwhile. The login stays locked. */
    studentId: uuid("student_id").references(() => studentProfiles.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (table) => [
    index("student_sessions_user_id_index").on(table.userId),
    index("student_sessions_student_id_index").on(table.studentId),
    pgPolicy("student_sessions_select_own", {
      for: "select",
      to: authenticatedRole,
      using: sql`${table.userId} = ${authUid}`,
    }),
    pgPolicy("student_sessions_insert_own", {
      for: "insert",
      to: authenticatedRole,
      withCheck: sql`${table.userId} = ${authUid} and ${table.sessionId} = (select app_private.current_session_id()) and ${table.studentId} in ${managedStudentIds}`,
    }),
  ],
);

/** For tables that a child must not reach from a parent's login, whatever other policies allow. */
export const hiddenInStudentMode = (tableName: string) =>
  pgPolicy(`${tableName}_not_in_student_mode`, {
    as: "restrictive",
    for: "all",
    to: authenticatedRole,
    using: sql`not ${inStudentMode}`,
  });
