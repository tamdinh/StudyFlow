import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../schema/index.ts";

export function createDatabase(url: string, options: { maxConnections?: number } = {}) {
  const client = postgres(url, {
    max: options.maxConnections ?? 10,
    connect_timeout: 10,
    // Supabase's transaction pooler does not support prepared statements.
    prepare: false,
    // Drops routine notices, such as "already exists, skipping", but keeps warnings.
    onnotice: (notice) => {
      if (notice.severity !== "NOTICE") console.warn(`${notice.severity}: ${notice.message}`);
    },
  });
  return {
    db: drizzle(client, { schema }),
    close: () => client.end({ timeout: 5 }),
  };
}

export type DatabaseConnection = ReturnType<typeof createDatabase>;

/**
 * Connects as the database owner, which bypasses Row Level Security. Use `withUserContext` for
 * work done on behalf of a user, and verify authorization explicitly everywhere else.
 */
export type Database = DatabaseConnection["db"];
