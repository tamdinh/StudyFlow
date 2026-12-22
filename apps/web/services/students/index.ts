import "server-only";
import { randomUUID } from "node:crypto";
import { withUserContext, type Database, type UserTransaction } from "@studyflow/database";
import {
  families,
  familyMembers,
  managedStudentIds,
  profiles,
  studentProfiles,
} from "@studyflow/database/schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { and, asc, eq, sql } from "drizzle-orm";
import type { StudentInput } from "@/lib/form-schemas";

// Every query runs as the user, so Row Level Security applies. It also lets a teacher read the
// students linked to them, so queries here ask for the students the user is responsible for.
const isManaged = sql`${studentProfiles.id} in ${managedStudentIds}`;

const studentColumns = {
  id: studentProfiles.id,
  familyId: studentProfiles.familyId,
  userId: studentProfiles.userId,
  displayName: studentProfiles.displayName,
  gradeLevel: studentProfiles.gradeLevel,
};

export type Student = Pick<typeof studentProfiles.$inferSelect, keyof typeof studentColumns>;

/** The children of the families the user is an adult of. */
export function listFamilyStudents(db: Database, claims: UserClaims): Promise<Student[]> {
  return withUserContext(db, claims, (tx) =>
    tx
      .select(studentColumns)
      .from(studentProfiles)
      .innerJoin(familyMembers, eq(familyMembers.familyId, studentProfiles.familyId))
      .where(eq(familyMembers.userId, claims.sub))
      .orderBy(asc(studentProfiles.createdAt), asc(studentProfiles.id)),
  );
}

/** The user's own student profile, if any, and their families' children. */
export function listManagedStudents(db: Database, claims: UserClaims): Promise<Student[]> {
  return withUserContext(db, claims, (tx) =>
    tx
      .select(studentColumns)
      .from(studentProfiles)
      .where(isManaged)
      .orderBy(asc(studentProfiles.displayName)),
  );
}

/** Null when there is no such student, or when the user is not responsible for them. */
export async function getStudent(
  db: Database,
  claims: UserClaims,
  studentId: string,
): Promise<Student | null> {
  const [student] = await withUserContext(db, claims, (tx) =>
    tx
      .select(studentColumns)
      .from(studentProfiles)
      .where(and(eq(studentProfiles.id, studentId), isManaged)),
  );
  return student ?? null;
}

/** The student profile of a user who signs in as a student. */
export async function getOwnStudent(db: Database, claims: UserClaims): Promise<Student | null> {
  const [student] = await withUserContext(db, claims, (tx) =>
    tx.select(studentColumns).from(studentProfiles).where(eq(studentProfiles.userId, claims.sub)),
  );
  return student ?? null;
}

/**
 * Adds a child to the given family, or else to the one the user belongs to. A user without a family
 * gets one, together with their first child.
 */
export function createFamilyStudent(
  db: Database,
  claims: UserClaims,
  input: StudentInput,
  nameFamily: (ownerName: string) => string,
  intoFamily?: string,
): Promise<string> {
  return withUserContext(db, claims, async (tx) => {
    const familyId = intoFamily ?? (await ensureFamily(tx, claims.sub, nameFamily));
    const id = randomUUID();
    await tx.insert(studentProfiles).values({
      id,
      familyId,
      displayName: input.displayName,
      gradeLevel: input.gradeLevel,
    });
    return id;
  });
}

async function ensureFamily(
  tx: UserTransaction,
  userId: string,
  nameFamily: (ownerName: string) => string,
): Promise<string> {
  // The lock makes a second request wait, and then find the family that the first one created.
  const [owner] = await tx
    .select({ displayName: profiles.displayName })
    .from(profiles)
    .where(eq(profiles.id, userId))
    .for("update");
  if (!owner) throw new Error("The user has no profile.");

  // "owner" sorts before "parent": the user's own family comes first.
  const [joined] = await tx
    .select({ familyId: familyMembers.familyId })
    .from(familyMembers)
    .where(eq(familyMembers.userId, userId))
    .orderBy(asc(familyMembers.role), asc(familyMembers.createdAt))
    .limit(1);
  if (joined) return joined.familyId;

  // The database makes the user its owner. Before that they cannot read the row, so no `returning`.
  const id = randomUUID();
  await tx.insert(families).values({ id, name: nameFamily(owner.displayName) });
  return id;
}

/** False when the student does not exist for this user. */
export async function updateStudent(
  db: Database,
  claims: UserClaims,
  studentId: string,
  { displayName, gradeLevel }: StudentInput,
): Promise<boolean> {
  const updated = await withUserContext(db, claims, (tx) =>
    tx
      .update(studentProfiles)
      .set({ displayName, gradeLevel })
      .where(eq(studentProfiles.id, studentId))
      .returning({ id: studentProfiles.id }),
  );
  return updated.length > 0;
}

/** False when the student does not exist for this user, or has their own login. */
export async function deleteStudent(
  db: Database,
  claims: UserClaims,
  studentId: string,
): Promise<boolean> {
  const deleted = await withUserContext(db, claims, (tx) =>
    tx
      .delete(studentProfiles)
      .where(eq(studentProfiles.id, studentId))
      .returning({ id: studentProfiles.id }),
  );
  return deleted.length > 0;
}
