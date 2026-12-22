import { randomUUID } from "node:crypto";
import { createDatabase, withUserContext } from "@studyflow/database";
import { invitations, studentProfiles } from "@studyflow/database/schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import {
  getOwnStudentFamilyName,
  listFamilies,
  removeParent,
  removeStudentFromFamily,
} from "@/services/families";
import { deleteAccount, getProfile } from "@/services/identity";
import {
  createFamilyStudent,
  getOwnStudent,
  getStudent,
  listFamilyStudents,
} from "@/services/students";
import {
  addToGroup,
  createGroup,
  endTeaching,
  getTeaching,
  listTeachers,
} from "@/services/teaching";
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
      targetName: "Gia đình Lan",
    });

    const results = await Promise.all(
      [second, third].map((user) => acceptInvitation(db, user, token, null)),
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

    await acceptInvitation(db, second, await createInvitation(db, parent, target), null);
    const orphaned = await createInvitation(db, second, target);
    await removeParent(db, second, familyId, second.sub);

    for (const token of [revoked, expired, orphaned, "unknown"]) {
      expect(await findInvitation(db, invitee, token)).toBeNull();
      expect(await acceptInvitation(db, invitee, token, null)).toBe("invalid");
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
    expect(await acceptInvitation(db, student, token, null)).toBe("wrong_account");
  });

  it("passes the family on when its owner deletes their account", async () => {
    const { parent, childId, familyId } = await familyOf("Lan");
    const second = await register("parent", "Hùng");
    const token = await createInvitation(db, parent, { kind: "family_parent", familyId });
    await acceptInvitation(db, second, token, null);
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

    expect(await acceptInvitation(db, other.parent, await invite(parent, familyId), null)).toBe(
      "wrong_account",
    );
    expect(await acceptInvitation(db, student, await invite(parent, familyId), null)).toBe(
      "accepted",
    );
    expect(await getOwnStudentFamilyName(db, student)).toBe("Gia đình Lan");
    expect(await getStudent(db, parent, own.id)).not.toBeNull();
    // Being in the family does not show the student the other children.
    expect(
      await withUserContext(db, student, (tx) => tx.select().from(studentProfiles)),
    ).toHaveLength(1);
    expect(
      await acceptInvitation(db, student, await invite(other.parent, other.familyId), null),
    ).toBe("has_family");

    expect(await removeStudentFromFamily(db, other.parent, own.id)).toBe(false);
    expect(await removeStudentFromFamily(db, student, own.id)).toBe(true);
    expect(await getStudent(db, parent, own.id)).toBeNull();
    expect(await getOwnStudentFamilyName(db, student)).toBeNull();
  });
});

describe("inviting students as a teacher", () => {
  it("shows the teacher only the students who accepted, and only to read", async () => {
    const teacher = await register("teacher", "Hoa");
    const { parent, childId } = await familyOf("Lan");
    const siblingId = await addChild(parent, "Bình");
    const student = await register("student", "Minh");
    const ownId = (await getOwnStudent(db, student))!.id;
    await createGroup(db, teacher, "Toán 5");
    const groupId = (await getTeaching(db, teacher)).groups[0]!.id;
    const token = await createInvitation(db, teacher, { kind: "teacher", groupId });

    // One link serves a whole class, but only for students the person answers for.
    expect(await acceptInvitation(db, parent, token, childId)).toBe("accepted");
    expect(await acceptInvitation(db, student, token, ownId)).toBe("accepted");
    expect(await acceptInvitation(db, student, token, siblingId)).toBe("wrong_account");
    expect(await acceptInvitation(db, parent, token, null)).toBe("wrong_account");

    const teaching = await getTeaching(db, teacher);
    expect(teaching.students.map(({ id }) => id).sort()).toEqual([childId, ownId].sort());
    expect(teaching.groups[0]!.studentIds.sort()).toEqual([childId, ownId].sort());
    expect(await listTeachers(db, parent, childId)).toEqual([
      { id: teacher.sub, displayName: "Hoa" },
    ]);

    // A linked student is not one of the teacher's own children.
    expect(await getStudent(db, teacher, childId)).toBeNull();
    expect(await listFamilyStudents(db, teacher)).toEqual([]);
    const changed = await withUserContext(db, teacher, (tx) =>
      tx
        .update(studentProfiles)
        .set({ displayName: "forged" })
        .where(eq(studentProfiles.id, childId))
        .returning({ id: studentProfiles.id }),
    );
    expect(changed).toEqual([]);
    expect(await isRefused(addToGroup(db, teacher, groupId, siblingId))).toBe(true);

    // Another teacher sees nothing and can touch nothing.
    const other = await register("teacher", "Tuấn");
    expect(await getTeaching(db, other)).toEqual({ students: [], groups: [] });
    expect(await isRefused(addToGroup(db, other, groupId, siblingId))).toBe(true);
    expect(await isRefused(createInvitation(db, other, { kind: "teacher", groupId }))).toBe(true);
    expect(await endTeaching(db, other, teacher.sub, childId)).toBe(false);

    expect(await endTeaching(db, parent, teacher.sub, childId)).toBe(true);
    const after = await getTeaching(db, teacher);
    expect(after.students.map(({ id }) => id)).toEqual([ownId]);
    expect(after.groups[0]!.studentIds).toEqual([ownId]);
  });
});
