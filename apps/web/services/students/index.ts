import "server-only";
import { randomUUID } from "node:crypto";
import { withUserContext, type Database, type UserTransaction } from "@studyflow/database";
import { families, familyMembers, profiles, studentProfiles } from "@studyflow/database/schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { and, asc, eq, isNotNull } from "drizzle-orm";
import type { StudentInput } from "@/lib/form-schemas";

// Row Level Security decides which students a user can reach: every query runs as that user.

const studentColumns = {
  id: studentProfiles.id,
  userId: studentProfiles.userId,
  displayName: studentProfiles.displayName,
  gradeLevel: studentProfiles.gradeLevel,
};

export type Student = Pick<typeof studentProfiles.$inferSelect, keyof typeof studentColumns>;

export function listFamilyStudents(db: Database, claims: UserClaims): Promise<Student[]> {
  return withUserContext(db, claims, (tx) =>
    tx
      .select(studentColumns)
      .from(studentProfiles)
      .where(isNotNull(studentProfiles.familyId))
      .orderBy(asc(studentProfiles.createdAt), asc(studentProfiles.id)),
  );
}

/** Null when there is no such student, or when this user may not know that there is. */
export async function getStudent(
  db: Database,
  claims: UserClaims,
  studentId: string,
): Promise<Student | null> {
  const [student] = await withUserContext(db, claims, (tx) =>
    tx.select(studentColumns).from(studentProfiles).where(eq(studentProfiles.id, studentId)),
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

/** Adds a child to the user's own family, which is created together with the first child. */
export function createFamilyStudent(
  db: Database,
  claims: UserClaims,
  input: StudentInput,
  nameFamily: (ownerName: string) => string,
): Promise<string> {
  return withUserContext(db, claims, async (tx) => {
    const familyId = await ensureOwnFamily(tx, claims.sub, nameFamily);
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

async function ensureOwnFamily(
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

  const [owned] = await tx
    .select({ familyId: familyMembers.familyId })
    .from(familyMembers)
    .where(and(eq(familyMembers.userId, userId), eq(familyMembers.role, "owner")));
  if (owned) return owned.familyId;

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
