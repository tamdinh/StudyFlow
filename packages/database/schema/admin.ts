import { sql } from "drizzle-orm";
import { boolean, check, pgTable, unique } from "drizzle-orm/pg-core";
import { primaryId, timestamps } from "./columns.ts";

/**
 * What the platform's administrator switches, in one row that a migration inserts. It has no
 * policies or grants: only the server reads and writes it.
 */
export const appSettings = pgTable(
  "app_settings",
  {
    id: primaryId(),
    /** Always true, and unique, so that there is only one row. */
    singleton: boolean("singleton").notNull().default(true),
    /** A trigger on `auth.users` refuses new accounts while this is false. */
    registrationOpen: boolean("registration_open").notNull().default(true),
    ...timestamps(),
  },
  (table) => [
    unique("app_settings_singleton_unique").on(table.singleton),
    check("app_settings_singleton_check", sql`${table.singleton}`),
  ],
).enableRLS();
