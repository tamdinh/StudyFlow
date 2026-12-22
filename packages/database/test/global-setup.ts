import { runMigrations } from "../src/migrate.ts";
import { localDatabaseUrl } from "./local-database.ts";

export default async function setup() {
  const url = localDatabaseUrl();
  try {
    await runMigrations(url);
  } catch (cause) {
    throw new Error(
      "Could not migrate the local database. Is it running? Start it with `pnpm supabase:start`.",
      { cause },
    );
  }
}
