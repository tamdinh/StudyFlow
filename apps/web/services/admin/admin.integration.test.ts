import { randomUUID } from "node:crypto";
import { createDatabase, withUserContext } from "@studyflow/database";
import {
  auditLog,
  families,
  profiles,
  questionAssets,
  studentProfiles,
} from "@studyflow/database/schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getProfile } from "@/services/identity";
import { createFamilyStudent, listFamilyStudents } from "@/services/students";
import { localDatabaseUrl } from "../../../../packages/database/test/local-database.ts";
import {
  deleteAccountAsAdmin,
  isAdminAccount,
  isRegistrationOpen,
  listAccounts,
  setAccountLocked,
  setRegistrationOpen,
} from ".";

const { db, close } = createDatabase(localDatabaseUrl(), { maxConnections: 3 });
const created: string[] = [];
const adminEmail = `admin-${randomUUID()}@example.com`;
const admins = [adminEmail];

type Person = UserClaims & { email: string };

async function register({ email = `${randomUUID()}@example.com`, confirmed = true } = {}) {
  const id = randomUUID();
  created.push(id);
  await db.execute(sql`
    insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
    values (${id}, ${email}, ${confirmed ? sql`now()` : sql`null`},
      ${JSON.stringify({ display_name: "Lan" })}::jsonb)`);
  return { sub: id, role: "authenticated", email } satisfies Person;
}

const account = async (person: Person) =>
  (await listAccounts(db, admins)).find(({ id }) => id === person.sub);

let admin: Person;
let parent: Person;

beforeAll(async () => {
  admin = await register({ email: adminEmail });
  parent = await register();
  await createFamilyStudent(db, parent, { displayName: "An", gradeLevel: 4 }, (name) => name);
});

afterAll(async () => {
  await setRegistrationOpen(db, admin, true);
  for (const id of created) await db.execute(sql`delete from auth.users where id = ${id}`);
  await close();
});

describe("who the administrator is", () => {
  it("is someone whose confirmed address the server names", async () => {
    expect(await isAdminAccount(db, admin.sub, admins)).toBe(true);
    expect(await isAdminAccount(db, parent.sub, admins)).toBe(false);
    expect(await isAdminAccount(db, admin.sub, [])).toBe(false);
  });

  it("is not someone who only registered with that address", async () => {
    const email = `${randomUUID()}@example.com`;
    const unconfirmed = await register({ email, confirmed: false });
    expect(await isAdminAccount(db, unconfirmed.sub, [email])).toBe(false);
  });
});

describe("the list of accounts", () => {
  it("shows what an administrator needs, and counts children", async () => {
    expect(await account(parent)).toMatchObject({
      name: "Lan",
      email: parent.email,
      isStudent: false,
      isAdmin: false,
      isConfirmed: true,
      isLocked: false,
      children: 1,
    });
    expect(await account(admin)).toMatchObject({ isAdmin: true, children: 0 });
  });
});

describe("locking", () => {
  it("hides everything from a login that was made before, and gives it back", async () => {
    expect(await setAccountLocked(db, admin, parent.sub, true, admins)).toBe(true);
    expect((await account(parent))?.isLocked).toBe(true);
    expect(await getProfile(db, parent)).toBeNull();
    expect(await listFamilyStudents(db, parent)).toEqual([]);
    await expect(
      withUserContext(db, parent, (tx) =>
        tx.insert(families).values({ id: randomUUID(), name: "Mới" }),
      ),
    ).rejects.toThrow();

    expect(await setAccountLocked(db, admin, parent.sub, false, admins)).toBe(true);
    expect(await getProfile(db, parent)).not.toBeNull();
    expect(await listFamilyStudents(db, parent)).toHaveLength(1);

    const actions = await db
      .select({ action: auditLog.action })
      .from(auditLog)
      .where(and(eq(auditLog.recordId, parent.sub), eq(auditLog.actorId, admin.sub)));
    expect(actions.map(({ action }) => action).sort()).toEqual(["lock", "unlock"]);
  });

  it("never reaches an administrator, not even oneself", async () => {
    const other = await register({ email: `${randomUUID()}@example.com` });
    const both = [...admins, other.email];
    expect(await setAccountLocked(db, admin, admin.sub, true, both)).toBe(false);
    expect(await setAccountLocked(db, admin, other.sub, true, both)).toBe(false);
    expect(await setAccountLocked(db, admin, randomUUID(), true, both)).toBe(false);
  });

  it("is checked by every table", async () => {
    const without = await db.execute<{ name: string }>(sql`
      select t.tablename as name from pg_tables t
      where t.schemaname = 'public' and not exists (
        select from pg_policies p
        where p.schemaname = 'public' and p.tablename = t.tablename
          and p.permissive = 'RESTRICTIVE' and p.qual like '%is_locked%')`);
    // A new table needs: CREATE POLICY "<table>_not_locked" ... AS RESTRICTIVE FOR ALL TO
    // authenticated USING (NOT (SELECT app_private.is_locked())).
    expect(without.map(({ name }) => name)).toEqual([]);
  });
});

describe("deleting an account", () => {
  it("needs the address, then removes the account and what only it was responsible for", async () => {
    const person = await register();
    const childId = await createFamilyStudent(
      db,
      person,
      { displayName: "Bình", gradeLevel: 5 },
      (name) => name,
    );
    const storageKey = `questions/${randomUUID()}.png`;
    await db
      .insert(questionAssets)
      .values({ ownerId: person.sub, storageKey, mimeType: "image/png", byteSize: 1 });
    // A locked account's files have to be found too.
    await setAccountLocked(db, admin, person.sub, true, admins);

    const attempt = (email: string) => deleteAccountAsAdmin(db, admin, person.sub, email, admins);
    expect(await attempt("someone@example.com")).toEqual({ status: "wrong_email" });
    expect(await attempt(` ${person.email.toUpperCase()} `)).toEqual({
      status: "deleted",
      files: [storageKey],
    });
    expect(await db.select().from(profiles).where(eq(profiles.id, person.sub))).toEqual([]);
    expect(await db.select().from(studentProfiles).where(eq(studentProfiles.id, childId))).toEqual(
      [],
    );
  });

  it("never removes an administrator", async () => {
    expect(await deleteAccountAsAdmin(db, admin, admin.sub, admin.email, admins)).toEqual({
      status: "refused",
    });
  });
});

describe("registration", () => {
  it("can be closed, which the database enforces, and opened again", async () => {
    await setRegistrationOpen(db, admin, false);
    expect(await isRegistrationOpen(db)).toBe(false);
    await expect(register()).rejects.toThrow();
    // Accounts that exist carry on.
    expect(await getProfile(db, parent)).not.toBeNull();

    await setRegistrationOpen(db, admin, true);
    expect(await isRegistrationOpen(db)).toBe(true);
    await expect(register()).resolves.toBeDefined();
  });
});
