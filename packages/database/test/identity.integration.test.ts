import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditLog, families, familyMembers, profiles, studentProfiles } from "../schema/index.ts";
import { createDatabase, withUserContext, type UserTransaction } from "../src/index.ts";
import { errorCode, INSUFFICIENT_PRIVILEGE } from "./error-code.ts";
import { localDatabaseUrl } from "./local-database.ts";

const { db, close } = createDatabase(localDatabaseUrl(), { maxConnections: 2 });
const createdUsers: string[] = [];

/** Registers a user as Supabase Auth does, which runs the trigger that creates the profile. */
async function register(metadata: Record<string, unknown>, email = `${randomUUID()}@example.com`) {
  const id = randomUUID();
  createdUsers.push(id);
  await db.execute(sql`
    insert into auth.users (id, email, raw_user_meta_data)
    values (${id}, ${email}, ${JSON.stringify(metadata)}::jsonb)`);
  return id;
}

const deleteUser = (id: string) => db.execute(sql`delete from auth.users where id = ${id}`);

const as = <Result>(userId: string, work: (tx: UserTransaction) => Promise<Result>) =>
  withUserContext(db, { sub: userId, role: "authenticated" }, work);

/** A parent with a family and one child who has no login. */
async function parentWithChild() {
  const parent = await register({ account_role: "parent", display_name: "Lan" });
  const familyId = randomUUID();
  const childId = randomUUID();
  await as(parent, async (tx) => {
    await tx.insert(families).values({ id: familyId, name: "Lan" });
    await tx.insert(studentProfiles).values({ id: childId, familyId, displayName: "An" });
  });
  return { parent, familyId, childId };
}

const studentsWith = (id: string) =>
  db.select().from(studentProfiles).where(eq(studentProfiles.id, id));

afterAll(async () => {
  if (createdUsers.length > 0) {
    await db.execute(sql`delete from auth.users where ${inArray(sql`id`, createdUsers)}`);
  }
  await close();
});

describe("registration", () => {
  const profileOf = async (id: string) => {
    const [profile] = await db.select().from(profiles).where(eq(profiles.id, id));
    return { name: profile?.displayName, roles: profile?.roles };
  };

  it("creates a profile with the chosen role and a tidy name", async () => {
    const id = await register({ account_role: "teacher", display_name: "  Cô \n Hoa " });
    expect(await profileOf(id)).toEqual({ name: "Cô Hoa", roles: ["teacher"] });
  });

  it("gives a student a student profile of their own", async () => {
    const id = await register({ account_role: "student", display_name: "Minh" });
    const rows = await as(id, (tx) => tx.select().from(studentProfiles));
    expect(rows).toMatchObject([{ userId: id, familyId: null, displayName: "Minh" }]);
  });

  it.each([
    [{}, "name"],
    [{ account_role: "admin", display_name: "   " }, "name"],
    [{ account_role: ["teacher"], display_name: "x".repeat(500) }, "x".repeat(80)],
  ])("is not blocked by unusable metadata", async (metadata, name) => {
    const id = await register(metadata, `name@${randomUUID()}.example.com`);
    expect(await profileOf(id)).toEqual({ name, roles: ["parent"] });
  });
});

describe("access between unrelated users", () => {
  let a: Awaited<ReturnType<typeof parentWithChild>>;
  let outsiders: string[];

  beforeAll(async () => {
    a = await parentWithChild();
    const b = await parentWithChild();
    outsiders = [
      b.parent,
      await register({ account_role: "teacher" }),
      await register({ account_role: "student" }),
    ];
  });

  it("lets a parent see and manage their own family", async () => {
    await as(a.parent, async (tx) => {
      expect(await tx.select().from(families)).toMatchObject([{ id: a.familyId }]);
      expect(await tx.select().from(familyMembers)).toMatchObject([
        { userId: a.parent, role: "owner" },
      ]);
      const updated = await tx
        .update(studentProfiles)
        .set({ gradeLevel: 5 })
        .where(eq(studentProfiles.id, a.childId))
        .returning();
      expect(updated).toMatchObject([{ gradeLevel: 5 }]);
    });
  });

  it("hides the family, its members and its children from everyone else", async () => {
    for (const outsider of outsiders) {
      await as(outsider, async (tx) => {
        const { id, familyId } = { id: a.childId, familyId: a.familyId };
        expect(await tx.select().from(profiles).where(eq(profiles.id, a.parent))).toEqual([]);
        expect(await tx.select().from(families).where(eq(families.id, familyId))).toEqual([]);
        expect(
          await tx.select().from(familyMembers).where(eq(familyMembers.familyId, familyId)),
        ).toEqual([]);
        expect(await tx.select().from(studentProfiles).where(eq(studentProfiles.id, id))).toEqual(
          [],
        );
        const change = { displayName: "forged" };
        expect(
          await tx
            .update(studentProfiles)
            .set(change)
            .where(eq(studentProfiles.id, id))
            .returning({ id: studentProfiles.id }),
        ).toEqual([]);
        expect(
          await tx
            .delete(studentProfiles)
            .where(eq(studentProfiles.id, id))
            .returning({ id: studentProfiles.id }),
        ).toEqual([]);
      });
    }
    expect(await studentsWith(a.childId)).toMatchObject([{ displayName: "An" }]);
  });

  it("stops everyone else from joining the family or adding children to it", async () => {
    for (const outsider of outsiders) {
      const join = as(outsider, (tx) =>
        tx.insert(familyMembers).values({ familyId: a.familyId, userId: outsider, role: "parent" }),
      );
      expect(await errorCode(join)).toBe(INSUFFICIENT_PRIVILEGE);
      const add = as(outsider, (tx) =>
        tx.insert(studentProfiles).values({ familyId: a.familyId, displayName: "X" }),
      );
      expect(await errorCode(add)).toBe(INSUFFICIENT_PRIVILEGE);
    }
  });

  it.each(["profiles", "families", "family_members", "student_profiles", "audit_log"])(
    "gives visitors nothing in %s",
    async (table) => {
      const read = db.transaction(async (tx) => {
        await tx.execute(sql`set local role anon`);
        await tx.execute(sql`select 1 from ${sql.identifier(table)} limit 1`);
      });
      expect(await errorCode(read)).toBe(INSUFFICIENT_PRIVILEGE);
    },
  );
});

describe("limits on what a user can change", () => {
  it("lets nobody link a student to a login or move one to another family", async () => {
    const { parent, childId } = await parentWithChild();
    const other = await parentWithChild();
    for (const change of [{ userId: other.parent }, { familyId: other.familyId }]) {
      const update = as(parent, (tx) =>
        tx.update(studentProfiles).set(change).where(eq(studentProfiles.id, childId)),
      );
      expect(await errorCode(update)).toBe(INSUFFICIENT_PRIVILEGE);
    }
    const insertLinked = as(parent, (tx) =>
      tx.insert(studentProfiles).values({ userId: parent, displayName: "X" }),
    );
    expect(await errorCode(insertLinked)).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("allows one owned family for each user", async () => {
    const { parent } = await parentWithChild();
    const second = as(parent, (tx) =>
      tx.insert(families).values({ id: randomUUID(), name: "Second" }),
    );
    expect(await errorCode(second)).toBe("23505");
  });

  it("lets a parent add the teacher role, but a student no other role", async () => {
    const setRoles = (id: string, roles: ("parent" | "teacher" | "student")[]) =>
      as(id, (tx) => tx.update(profiles).set({ roles }).where(eq(profiles.id, id)));
    const parent = await register({ account_role: "parent" });
    expect(await errorCode(setRoles(parent, ["parent", "teacher"]))).toBe("no error");
    expect(await errorCode(setRoles(parent, ["parent", "student"]))).toBe("23514");
    expect(await errorCode(setRoles(parent, []))).toBe("23514");
  });

  it("does not let a family delete a student who has a login", async () => {
    const { parent, familyId } = await parentWithChild();
    const student = await register({ account_role: "student" });
    await db.update(studentProfiles).set({ familyId }).where(eq(studentProfiles.userId, student));
    const deleted = await as(parent, (tx) =>
      tx.delete(studentProfiles).where(eq(studentProfiles.userId, student)).returning(),
    );
    expect(deleted).toEqual([]);
  });
});

describe("deleting an account", () => {
  it("removes a family without adults and its children, but not a student's own profile", async () => {
    const { parent, familyId, childId } = await parentWithChild();
    const student = await register({ account_role: "student" });
    await db.update(studentProfiles).set({ familyId }).where(eq(studentProfiles.userId, student));

    await deleteUser(parent);
    expect(await db.select().from(families).where(eq(families.id, familyId))).toEqual([]);
    expect(await studentsWith(childId)).toEqual([]);
    const own = db.select().from(studentProfiles).where(eq(studentProfiles.userId, student));
    expect(await own).toMatchObject([{ familyId: null }]);

    await deleteUser(student);
    expect(await own).toEqual([]);
  });

  it("keeps a family that still has another adult", async () => {
    const { parent, familyId, childId } = await parentWithChild();
    const other = await register({ account_role: "parent" });
    await db.insert(familyMembers).values({ familyId, userId: other, role: "parent" });
    await deleteUser(parent);
    expect(await as(other, (tx) => tx.select().from(studentProfiles))).toMatchObject([
      { id: childId },
    ]);
  });
});

describe("audit log", () => {
  it("records who changed which columns, without the values, and is not readable", async () => {
    const { parent, childId } = await parentWithChild();
    await as(parent, (tx) =>
      tx
        .update(studentProfiles)
        .set({ displayName: "Bình", gradeLevel: 3 })
        .where(eq(studentProfiles.id, childId)),
    );
    await as(parent, (tx) => tx.delete(studentProfiles).where(eq(studentProfiles.id, childId)));

    const entries = await db
      .select({
        actorId: auditLog.actorId,
        action: auditLog.action,
        changedColumns: auditLog.changedColumns,
      })
      .from(auditLog)
      .where(and(eq(auditLog.tableName, "student_profiles"), eq(auditLog.recordId, childId)))
      .orderBy(auditLog.createdAt);
    expect(entries).toEqual([
      { actorId: parent, action: "insert", changedColumns: null },
      { actorId: parent, action: "update", changedColumns: ["display_name", "grade_level"] },
      { actorId: parent, action: "delete", changedColumns: null },
    ]);
    const read = as(parent, (tx) => tx.select().from(auditLog));
    expect(await errorCode(read)).toBe(INSUFFICIENT_PRIVILEGE);
  });
});
