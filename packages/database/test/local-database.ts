const isLocal = (url: string) =>
  ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);

/** The integration tests write to the database, so they refuse any host that is not local. */
export function localDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is not set. Copy .env.example to .env first.");
  }
  if (!isLocal(url)) {
    throw new Error("Integration tests only run against a local database.");
  }
  return url;
}

/** Tests that sign up create real accounts, so Supabase has to be local too. */
export function requireLocalSupabase(): void {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (url && !isLocal(url)) {
    throw new Error("Tests only run against a local Supabase. A shell variable wins over .env.");
  }
}
