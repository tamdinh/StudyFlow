import { createHash, randomUUID } from "node:crypto";
import { createDatabase, withUserContext } from "@studyflow/database";
import {
  invitations,
  studentProfiles,
  teacherStudentRelationships,
} from "@studyflow/database/schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import {
  getOwnStudentFamilyName,
  listFamilies,
  removeParent,
  removeStudentFromFamily,
} from "@/services/families";
import { deleteAccount, getProfile, updateAdultAccount } from "@/services/identity";
import {
  createFamilyStudent,
  getOwnStudent,
  getStudent,
  listFamilyStudents,
} from "@/services/students";
import { localDatabaseUrl } from "../../../../packages/database/test/local-database.ts";
import {
  acceptInvitation,
  createInvitation,
  findInvitation,
  listOpenInvitations,
  revokeInvitation,
} from ".";

const { db, close } = createDatabase(localDatabaseUrl(), { maxConnections: 5 });
const users: string[] = [];

async function register(role: string, name: string): Promise<UserClaims> {
  const id = randomUUID();
  users.push(id);
  await db.execute(sql`
    insert into auth.users (id, email, raw_user_meta_data) values (${id}, ${`${id}@example.com`},
      ${JSON.stringify({ account_role: role, display_name: name })}::jsonb)`);
  return { sub: id, role: "authenticated" };
}

const addChild = (parent: UserClaims, displayName: string, familyId?: string) =>
  createFamilyStudent(
    db,
    parent,
    { displayName, gradeLevel: null },
    (name) => `Gia đình ${name}`,
    familyId,
  );

async function familyOf(name: string) {
  const parent = await register("parent", name);
  const childId = await addChild(parent, "An");
  const [family] = await listFamilies(db, parent);
  return { parent, childId, familyId: family!.id };
}

const isRefused = (work: Promise<unknown>) =>
  work.then(
    () => false,
    () => true,
  );

afterAll(async () => {
  for (const id of users) await db.execute(sql`delete from auth.users where id = ${id}`);
  await close();
});

describe("inviting a parent", () => {
  it("opens the family to one person, once", async () => {
    const { parent, childId, familyId } = await familyOf("Lan");
    const second = await register("teacher", "Hùng");
    const third = await register("parent", "Mai");
    const token = await createInvitation(db, parent, { kind: "family_parent", familyId });
    expect(await findInvitation(db, second, token)).toEqual({
      kind: "family_parent",
      inviterName: "Lan",
      familyName: "Gia đình Lan",
    });

    const results = await Promise.all(
      [second, third].map((user) => acceptInvitation(db, user, token)),
    );
    expect(results.sort()).toEqual(["accepted", "invalid"]);
    const [joined, refused] = (await getStudent(db, second, childId))
      ? [second, third]
      : [third, second];
    expect(await getStudent(db, joined, childId)).toMatchObject({ displayName: "An" });
    expect(await getStudent(db, refused, childId)).toBeNull();
    expect((await getProfile(db, joined))?.roles).toContain("parent");

    const [family] = await listFamilies(db, joined);
    expect(family?.adults).toMatchObject([
      { userId: parent.sub, displayName: "Lan", isOwner: true },
      { userId: joined.sub, isOwner: false },
    ]);

    // A child added by the second parent goes into the shared family.
    await addChild(joined, "Bình");
    expect(await listFamilyStudents(db, parent)).toHaveLength(2);

    // The second parent cannot remove the owner, and the owner cannot leave.
    expect(await removeParent(db, joined, familyId, parent.sub)).toBe(false);
    expect(await removeParent(db, parent, familyId, parent.sub)).toBe(false);
    expect(await removeParent(db, parent, familyId, joined.sub)).toBe(true);
    expect(await getStudent(db, joined, childId)).toBeNull();
  });

  it("stops working when it is revoked, expired, or its creator has left", async () => {
    const { parent, familyId } = await familyOf("Lan");
    const second = await register("parent", "Hùng");
    const invitee = await register("parent", "Mai");
    const target = { kind: "family_parent", familyId } as const;

    const revoked = await createInvitation(db, parent, target);
    const [open] = await listOpenInvitations(db, parent);
    expect(await revokeInvitation(db, invitee, open!.id)).toBe(false);
    expect(await revokeInvitation(db, parent, open!.id)).toBe(true);

    const expired = await createInvitation(db, parent, target);
    await db
      .update(invitations)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(invitations.familyId, familyId));

    await acceptInvitation(db, second, await createInvitation(db, parent, target));
    const orphaned = await createInvitation(db, second, target);
    await removeParent(db, second, familyId, second.sub);

    for (const token of [revoked, expired, orphaned, "unknown"]) {
      expect(await findInvitation(db, invitee, token)).toBeNull();
      expect(await acceptInvitation(db, invitee, token)).toBe("invalid");
    }
  });

  it("cannot be created for someone else's family, or used by a student", async () => {
    const { parent, familyId } = await familyOf("Lan");
    const stranger = await register("parent", "Hùng");
    const target = { kind: "family_parent", familyId } as const;
    expect(await isRefused(createInvitation(db, stranger, target))).toBe(true);
    expect(await isRefused(addChild(stranger, "X", familyId))).toBe(true);

    const student = await register("student", "Minh");
    const token = await createInvitation(db, parent, target);
    expect(await acceptInvitation(db, student, token)).toBe("wrong_account");
  });

  it("passes the family on when its owner deletes their account", async () => {
    const { parent, childId, familyId } = await familyOf("Lan");
    const second = await register("parent", "Hùng");
    const token = await createInvitation(db, parent, { kind: "family_parent", familyId });
    await acceptInvitation(db, second, token);
    await deleteAccount(db, parent);
    expect(await getProfile(db, parent)).toBeNull();
    expect(await listFamilies(db, second)).toMatchObject([
      { adults: [{ userId: second.sub, isOwner: true }] },
    ]);
    expect(await getStudent(db, second, childId)).not.toBeNull();
  });
});

describe("inviting a student who has a login", () => {
  it("lets the parents see them until either side ends it", async () => {
    const { parent, familyId } = await familyOf("Lan");
    const other = await familyOf("Hùng");
    const student = await register("student", "Minh");
    const own = (await getOwnStudent(db, student))!;
    const invite = (from: UserClaims, id: string) =>
      createInvitation(db, from, { kind: "family_student", familyId: id });

    expect(await acceptInvitation(db, other.parent, await invite(parent, familyId))).toBe(
      "wrong_account",
    );
    expect(await acceptInvitation(db, student, await invite(parent, familyId))).toBe("accepted");
    expect(await getOwnStudentFamilyName(db, student)).toBe("Gia đình Lan");
    expect(await getStudent(db, parent, own.id)).not.toBeNull();
    // Being in the family does not show the student the other children.
    expect(
      await withUserContext(db, student, (tx) => tx.select().from(studentProfiles)),
    ).toHaveLength(1);
    expect(await acceptInvitation(db, student, await invite(other.parent, other.familyId))).toBe(
      "has_family",
    );

    expect(await removeStudentFromFamily(db, other.parent, own.id)).toBe(false);
    expect(await removeStudentFromFamily(db, student, own.id)).toBe(true);
    expect(await getStudent(db, parent, own.id)).toBeNull();
    expect(await getOwnStudentFamilyName(db, student)).toBeNull();
  });
});

describe("a teacher from before the platform was for families only", () => {
  it("sees no linked student, and their open link no longer works", async () => {
    const teacher = await register("teacher", "Hoa");
    const { parent, childId } = await familyOf("Lan");
    await db
      .insert(teacherStudentRelationships)
      .values({ teacherId: teacher.sub, studentId: childId });
    expect(await withUserContext(db, teacher, (tx) => tx.select().from(studentProfiles))).toEqual(
      [],
    );

    const token = "teacher-link";
    await db.insert(invitations).values({
      kind: "teacher",
      createdBy: teacher.sub,
      tokenHash: createHash("sha256").update(token).digest("hex"),
      expiresAt: new Date(Date.now() + 60_000),
    });
    expect(await listOpenInvitations(db, teacher)).toEqual([]);
    expect(await findInvitation(db, parent, token)).toBeNull();
    expect(await acceptInvitation(db, parent, token)).toBe("invalid");
    // Not even for someone who calls the database function themselves.
    const [row] = await withUserContext(db, parent, (tx) =>
      tx.execute<{ result: string }>(sql`
        select app_private.accept_invitation(
          encode(sha256(${token}::bytea), 'hex'), ${childId}::uuid) as result`),
    );
    expect(row!.result).toBe("invalid");
  });

  it("can use the platform as a parent, without losing the old role", async () => {
    const teacher = await register("teacher", "Hoa");
    await updateAdultAccount(db, teacher, { displayName: "Hoa Lê" });
    const childId = await addChild(teacher, "An");
    expect(await getStudent(db, teacher, childId)).toMatchObject({ displayName: "An" });
    expect(await getProfile(db, teacher)).toMatchObject({
      displayName: "Hoa Lê",
      roles: ["teacher"],
    });
  });
});
