import "server-only";
import { withUserContext, type Database } from "@studyflow/database";
import { profiles, studentProfiles } from "@studyflow/database/schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { eq } from "drizzle-orm";
import type { AdultAccountInput, StudentInput } from "@/lib/form-schemas";

export type Profile = Pick<typeof profiles.$inferSelect, "id" | "displayName" | "roles">;

/** Null when the account was deleted while a token for it is still valid. */
export async function getProfile(db: Database, claims: UserClaims): Promise<Profile | null> {
  const [profile] = await withUserContext(db, claims, (tx) =>
    tx
      .select({ id: profiles.id, displayName: profiles.displayName, roles: profiles.roles })
      .from(profiles)
      .where(eq(profiles.id, claims.sub)),
  );
  return profile ?? null;
}

export async function updateAdultAccount(
  db: Database,
  claims: UserClaims,
  { displayName, roles }: AdultAccountInput,
): Promise<void> {
  await withUserContext(db, claims, (tx) =>
    tx.update(profiles).set({ displayName, roles }).where(eq(profiles.id, claims.sub)),
  );
}

/** A student with a login has one name, kept in both the account and the student profile. */
export async function updateStudentAccount(
  db: Database,
  claims: UserClaims,
  { displayName, gradeLevel }: StudentInput,
): Promise<void> {
  await withUserContext(db, claims, async (tx) => {
    await tx.update(profiles).set({ displayName }).where(eq(profiles.id, claims.sub));
    await tx
      .update(studentProfiles)
      .set({ displayName, gradeLevel })
      .where(eq(studentProfiles.userId, claims.sub));
  });
}
