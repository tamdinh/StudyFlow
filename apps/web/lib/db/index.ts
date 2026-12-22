import "server-only";
import { createDatabase, type Database, type DatabaseConnection } from "@studyflow/database";
import { getServerEnv } from "@/lib/env/server";

// Kept on globalThis so that hot reloading in development reuses one connection pool.
const store = globalThis as typeof globalThis & { studyflowDatabase?: DatabaseConnection };

export function getDatabase(): Database {
  store.studyflowDatabase ??= createDatabase(getServerEnv().DATABASE_URL);
  return store.studyflowDatabase.db;
}
