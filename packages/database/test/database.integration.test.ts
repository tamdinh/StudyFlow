import { eq, sql } from "drizzle-orm";
import { getTableConfig, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { primaryId, timestamps } from "../schema/index.ts";
import { createDatabase, withUserContext } from "../src/index.ts";
import { runMigrations } from "../src/migrate.ts";
import { localDatabaseUrl } from "./local-database.ts";

const url = localDatabaseUrl();
// One connection, so a role or claim that leaked from a transaction would be seen by the next query.
const { db, close } = createDatabase(url, { maxConnections: 1 });

const alice = { sub: "00000000-0000-4000-8000-00000000000a", role: "authenticated" } as const;
const bob = { sub: "00000000-0000-4000-8000-00000000000b", role: "authenticated" } as const;

// A table that exists only for this test. It stands in for the ones later phases add.
const notes = pgTable("test_probe_notes", {
  id: primaryId(),
  ownerId: uuid("owner_id").notNull(),
  body: text("body").notNull(),
  ...timestamps(),
});
const notesName = sql.identifier(getTableConfig(notes).name);

const dropNotes = () => db.execute(sql`drop table if exists public.${notesName}`);

/** Tables in the API-exposed schema that anyone granted access could read in full. */
const tablesWithoutRls = async (connection: Pick<typeof db, "execute">) => {
  const rows = await connection.execute<{ name: string }>(sql`
    select c.relname as name from pg_class c
    where c.relnamespace = 'public'::regnamespace
      and c.relkind in ('r', 'p') and not c.relrowsecurity
    order by 1`);
  return rows.map((row) => row.name);
};

/** PostgreSQL's own error code; Drizzle wraps the driver error as the cause. */
const errorCode = (promise: Promise<unknown>) =>
  promise.then(
    () => "no error",
    (error: { code?: string; cause?: { code?: string } }) => error.cause?.code ?? error.code,
  );
const INSUFFICIENT_PRIVILEGE = "42501";

beforeAll(async () => {
  await dropNotes();
  await db.execute(sql`
    create table public.${notesName} (
      id uuid primary key default gen_random_uuid(),
      owner_id uuid not null,
      body text not null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    )`);
});

afterAll(async () => {
  await dropNotes();
  await close();
});

describe("migrations", () => {
  it("can be applied again without changing anything", async () => {
    const count = () =>
      db.execute(sql`select count(*)::int as n from drizzle.__drizzle_migrations`);
    const before = await count();
    await runMigrations(url);
    expect(await count()).toEqual(before);
    expect(before[0]?.n).toBeGreaterThan(0);
  });
});

describe("deny by default", () => {
  it.each(["anon", "authenticated"])("gives %s no access to a new table", async (role) => {
    const [row] = await db.execute(sql`
      select has_table_privilege(${role}, 'public.test_probe_notes',
        'select, insert, update, delete, truncate, references, trigger') as allowed`);
    expect(row?.allowed).toBe(false);
  });

  it.each(["anon", "authenticated"])("does not let %s call a new function", async (role) => {
    await db
      .transaction(async (tx) => {
        await tx.execute(
          sql`create function public.test_probe_fn() returns int language sql as 'select 1'`,
        );
        const [row] = await tx.execute(
          sql`select has_function_privilege(${role}, 'public.test_probe_fn()', 'execute') as allowed`,
        );
        expect(row?.allowed).toBe(false);
        tx.rollback();
      })
      .catch((error: Error) => {
        if (error.constructor.name !== "TransactionRollbackError") throw error;
      });
  });

  it("has Row Level Security enabled on every table in the public schema", async () => {
    // The probe has no RLS yet, which shows that the check can fail.
    expect(await tablesWithoutRls(db)).toEqual(["test_probe_notes"]);
  });
});

describe("withUserContext", () => {
  beforeAll(async () => {
    await db.execute(sql`alter table public.${notesName} enable row level security`);
    await db.execute(sql`grant select, insert, update on public.${notesName} to authenticated`);
    await db.execute(sql`
      create policy own_notes on public.${notesName} to authenticated
      using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()))`);
    await db.insert(notes).values([
      { ownerId: alice.sub, body: "from Alice" },
      { ownerId: bob.sub, body: "from Bob" },
    ]);
  });

  it("isolates users from each other", async () => {
    const read = (user: typeof alice | typeof bob) =>
      withUserContext(db, user, (tx) => tx.select({ body: notes.body }).from(notes));
    expect(await read(alice)).toEqual([{ body: "from Alice" }]);
    expect(await read(bob)).toEqual([{ body: "from Bob" }]);
  });

  it("stops a user from writing as someone else", async () => {
    const insert = withUserContext(db, alice, (tx) =>
      tx.insert(notes).values({ ownerId: bob.sub, body: "forged" }),
    );
    expect(await errorCode(insert)).toBe(INSUFFICIENT_PRIVILEGE);

    const updated = await withUserContext(db, alice, (tx) =>
      tx.update(notes).set({ body: "forged" }).where(eq(notes.ownerId, bob.sub)).returning(),
    );
    expect(updated).toEqual([]);
  });

  it("leaves no role or claims behind on the connection", async () => {
    const identity = sql`select current_user as role, auth.uid() as uid`;
    const [inside] = await withUserContext(db, alice, (tx) => tx.execute(identity));
    expect(inside).toEqual({ role: "authenticated", uid: alice.sub });

    await expect(
      withUserContext(db, alice, () => Promise.reject(new Error("work failed"))),
    ).rejects.toThrow("work failed");
    const [outside] = await db.execute(identity);
    expect(outside).toEqual({ role: "postgres", uid: null });
  });

  it.each([
    { sub: "not-a-uuid", role: "authenticated" },
    { sub: alice.sub, role: "service_role" },
  ])("rejects claims that are not a signed-in user's: $sub $role", async (claims) => {
    await expect(
      withUserContext(db, claims as typeof alice, () => Promise.resolve()),
    ).rejects.toThrow();
  });
});

describe("app_private.set_updated_at", () => {
  it("overrides whatever updated_at a writer supplies", async () => {
    await db.execute(sql`
      create trigger set_updated_at before update on public.${notesName}
      for each row execute function app_private.set_updated_at()`);
    const [note] = await db
      .update(notes)
      .set({ updatedAt: new Date("2000-01-01") })
      .where(eq(notes.ownerId, alice.sub))
      .returning();
    expect(note!.updatedAt.getTime()).toBeGreaterThan(note!.createdAt.getTime());
  });
});
