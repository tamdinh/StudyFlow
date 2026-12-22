import "server-only";
import { withUserContext, type Database } from "@studyflow/database";
import { families, familyMembers, profiles } from "@studyflow/database/schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { and, asc, eq, sql } from "drizzle-orm";

export type Family = {
  id: string;
  name: string;
  adults: { userId: string; displayName: string; isOwner: boolean }[];
};

/** The families the user is an adult of, their own first. */
export async function listFamilies(db: Database, claims: UserClaims): Promise<Family[]> {
  const rows = await withUserContext(db, claims, (tx) =>
    tx
      .select({
        id: families.id,
        name: families.name,
        userId: familyMembers.userId,
        displayName: profiles.displayName,
        role: familyMembers.role,
      })
      .from(families)
      .innerJoin(familyMembers, eq(familyMembers.familyId, families.id))
      .innerJoin(profiles, eq(profiles.id, familyMembers.userId))
      .orderBy(asc(families.createdAt), asc(familyMembers.role), asc(familyMembers.createdAt)),
  );
  const byId = new Map<string, Family>();
  for (const { id, name, userId, displayName, role } of rows) {
    const family = byId.get(id) ?? { id, name, adults: [] };
    family.adults.push({ userId, displayName, isOwner: role === "owner" });
    byId.set(id, family);
  }
  const isOwn = ({ adults }: Family) =>
    adults.some(({ userId, isOwner }) => isOwner && userId === claims.sub);
  return [...byId.values()].sort((a, b) => Number(isOwn(b)) - Number(isOwn(a)));
}

/** The name of the family that a student with a login belongs to. */
export async function getOwnStudentFamilyName(
  db: Database,
  claims: UserClaims,
): Promise<string | null> {
  const [family] = await withUserContext(db, claims, (tx) =>
    tx
      .select({ name: families.name })
      .from(families)
      .where(eq(families.id, sql`app_private.own_student_family_id()`)),
  );
  return family?.name ?? null;
}

/** Leaves a family, or removes another parent from one's own. False when that is not allowed. */
export async function removeParent(
  db: Database,
  claims: UserClaims,
  familyId: string,
  userId: string,
): Promise<boolean> {
  const removed = await withUserContext(db, claims, (tx) =>
    tx
      .delete(familyMembers)
      .where(and(eq(familyMembers.familyId, familyId), eq(familyMembers.userId, userId)))
      .returning({ id: familyMembers.id }),
  );
  return removed.length > 0;
}

/** Takes a student who has a login out of their family. */
export async function removeStudentFromFamily(
  db: Database,
  claims: UserClaims,
  studentId: string,
): Promise<boolean> {
  const [row] = await withUserContext(db, claims, (tx) =>
    tx.execute<{ removed: boolean }>(
      sql`select app_private.remove_student_from_family(${studentId}) as removed`,
    ),
  );
  return row?.removed ?? false;
}
