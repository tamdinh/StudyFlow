import { sql } from "drizzle-orm";
import { pgPolicy } from "drizzle-orm/pg-core";
import { authenticatedRole } from "drizzle-orm/supabase";

/*
 * A table that a signed-in user can write needs one of these, unless its own policies already refuse
 * student mode. A test checks it. Apart from the other schema files, so that any of them can import it.
 */

/** True once a parent has handed the device to a child. Policies use it to hide the parent's data. */
export const inStudentMode = sql`(select app_private.in_student_mode())`;

/** For tables that a child must not reach from a parent's login, whatever other policies allow. */
export const hiddenInStudentMode = (tableName: string) =>
  pgPolicy(`${tableName}_not_in_student_mode`, {
    as: "restrictive",
    for: "all",
    to: authenticatedRole,
    using: sql`not ${inStudentMode}`,
  });

/** For tables that the pages of a child read, but that only the parent may change. */
export const unchangeableInStudentMode = (tableName: string) => {
  const allowed = sql`not ${inStudentMode}`;
  const policy = { as: "restrictive", to: authenticatedRole } as const;
  return [
    pgPolicy(`${tableName}_no_insert_in_student_mode`, {
      ...policy,
      for: "insert",
      withCheck: allowed,
    }),
    pgPolicy(`${tableName}_no_update_in_student_mode`, {
      ...policy,
      for: "update",
      using: allowed,
    }),
    pgPolicy(`${tableName}_no_delete_in_student_mode`, {
      ...policy,
      for: "delete",
      using: allowed,
    }),
  ];
};
