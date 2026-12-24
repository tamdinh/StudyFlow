import { randomUUID } from "node:crypto";
import { createDatabase, withUserContext } from "@studyflow/database";
import { userClaimsSchema } from "@studyflow/validation/user-claims";
import { createServerClient } from "@supabase/ssr";
import { sql } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { publicEnv } from "@/lib/env/public";
import { refreshSession } from "@/lib/supabase/session";
import {
  localDatabaseUrl,
  requireLocalSupabase,
} from "../../../packages/database/test/local-database.ts";

requireLocalSupabase();
const { db, close } = createDatabase(localDatabaseUrl(), { maxConnections: 1 });

/** A Supabase client whose cookies live in a map, standing in for one person's browser. */
function browser() {
  const jar = new Map<string, string>();
  const supabase = createServerClient(
    publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll: () => [...jar].map(([name, value]) => ({ name, value })),
        setAll: (cookies) => cookies.forEach(({ name, value }) => jar.set(name, value)),
      },
    },
  );
  return { jar, supabase };
}

const request = (jar: Map<string, string>) =>
  new NextRequest("http://localhost:3000/", {
    headers: { cookie: [...jar].map(([name, value]) => `${name}=${value}`).join("; ") },
  });

/** Rewrites the stored session so that it looks as if its access token expired an hour ago. */
function expireSession(jar: Map<string, string>) {
  const prefix = "base64-";
  // A long session is split over numbered cookies.
  const names = [...jar.keys()].filter((name) => /-auth-token(\.\d+)?$/.test(name)).sort();
  const stored = names.map((name) => jar.get(name)).join("");
  expect(stored.startsWith(prefix)).toBe(true);
  const session = JSON.parse(Buffer.from(stored.slice(prefix.length), "base64url").toString());
  session.expires_at = Math.floor(Date.now() / 1000) - 3600;
  const cookie = prefix + Buffer.from(JSON.stringify(session)).toString("base64url");
  const size = Math.ceil(cookie.length / names.length);
  names.forEach((name, index) => jar.set(name, cookie.slice(index * size, (index + 1) * size)));
}

describe("Supabase Auth", () => {
  const email = `probe-${randomUUID()}@example.com`;
  const { jar, supabase } = browser();
  let userId: string;

  beforeAll(async () => {
    const password = randomUUID();
    await supabase.auth.signUp({ email, password });
    await db.execute(sql`update auth.users set email_confirmed_at = now() where email = ${email}`);
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    userId = data.user.id;
  });

  afterAll(async () => {
    await db.execute(sql`delete from auth.users where email = ${email}`);
    await close();
  });

  it("gives verified claims that the database accepts as the same user", async () => {
    const { data, error } = await supabase.auth.getClaims();
    expect(error).toBeNull();
    const claims = userClaimsSchema.parse(data?.claims);
    const [row] = await withUserContext(db, claims, (tx) =>
      tx.execute(sql`select auth.uid() as uid`),
    );
    expect(row?.uid).toBe(userId);
  });

  it("leaves a valid session, and a visitor without one, alone", async () => {
    expect((await refreshSession(request(jar))).cookies.getAll()).toEqual([]);
    expect((await refreshSession(request(new Map()))).cookies.getAll()).toEqual([]);
  });

  it("refreshes an expired session and forbids caching the response", async () => {
    const expired = new Map(jar);
    expireSession(expired);

    const response = await refreshSession(request(expired));
    const renewed = new Map(response.cookies.getAll().map(({ name, value }) => [name, value]));
    expect(renewed.size).toBeGreaterThan(0);
    expect(response.headers.get("cache-control")).toContain("no-store");

    // The renewed session is usable as it is, with no further refresh.
    expect((await refreshSession(request(renewed))).cookies.getAll()).toEqual([]);
  });
});
