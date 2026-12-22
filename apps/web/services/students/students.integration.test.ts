import { randomUUID } from "node:crypto";
import { createDatabase } from "@studyflow/database";
import { families } from "@studyflow/database/schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getProfile, updateStudentAccount } from "@/services/identity";
import { localDatabaseUrl } from "../../../../packages/database/test/local-database.ts";
import {
  createFamilyStudent,
  deleteStudent,
  getOwnStudent,
  getStudent,
  listFamilyStudents,
  updateStudent,
} from ".";

const { db, close } = createDatabase(localDatabaseUrl(), { maxConnections: 5 });
const familyName = (name: string) => `Gia đình ${name}`;

async function register(role: string, name: string): Promise<UserClaims> {
  const id = randomUUID();
  await db.execute(sql`
    insert into auth.users (id, email, raw_user_meta_data) values (${id}, ${`${id}@example.com`},
      ${JSON.stringify({ account_role: role, display_name: name })}::jsonb)`);
  return { sub: id, role: "authenticated" };
}

// Unique, because other tests leave families behind in the local database.
const parentName = randomUUID();
let parent: UserClaims;
let stranger: UserClaims;
let student: UserClaims;

beforeAll(async () => {
  parent = await register("parent", parentName);
  stranger = await register("parent", "Hùng");
  student = await register("student", "Minh");
});

afterAll(async () => {
  for (const { sub } of [parent, stranger, student]) {
    await db.execute(sql`delete from auth.users where id = ${sub}`);
  }
  await close();
});

describe("a family's students", () => {
  it("puts children that are added at the same moment in one new family", async () => {
    const names = ["An", "Bình", "Chi"];
    await Promise.all(
      names.map((displayName) =>
        createFamilyStudent(db, parent, { displayName, gradeLevel: 5 }, familyName),
      ),
    );
    const students = await listFamilyStudents(db, parent);
    expect(students.map((child) => child.displayName).sort()).toEqual(names);
    const named = await db
      .select()
      .from(families)
      .where(eq(families.name, familyName(parentName)));
    expect(named).toHaveLength(1);
  });

  it("can be changed and deleted by the parent, and by nobody else", async () => {
    const input = { displayName: "Dũng", gradeLevel: null };
    const id = await createFamilyStudent(db, parent, input, familyName);

    expect(await getStudent(db, stranger, id)).toBeNull();
    expect(await updateStudent(db, stranger, id, input)).toBe(false);
    expect(await deleteStudent(db, stranger, id)).toBe(false);

    expect(await updateStudent(db, parent, id, { displayName: "Duy", gradeLevel: 9 })).toBe(true);
    expect(await getStudent(db, parent, id)).toMatchObject({ displayName: "Duy", gradeLevel: 9 });
    expect(await deleteStudent(db, parent, id)).toBe(true);
    expect(await getStudent(db, parent, id)).toBeNull();
  });
});

describe("a student with a login", () => {
  it("keeps one name in the account and the student profile", async () => {
    await updateStudentAccount(db, student, { displayName: "Minh Anh", gradeLevel: 7 });
    expect(await getProfile(db, student)).toMatchObject({ displayName: "Minh Anh" });
    expect(await getOwnStudent(db, student)).toMatchObject({
      displayName: "Minh Anh",
      gradeLevel: 7,
    });
  });
});
