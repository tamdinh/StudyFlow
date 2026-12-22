import "server-only";
import { withUserContext, type Database } from "@studyflow/database";
import { profiles, studentProfiles } from "@studyflow/database/schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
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

/**
 * Deletes the user, and everything that only they are responsible for: see the triggers in the
 * database's `identity` migration. Tokens issued before stay valid for a while, but find no data.
 */
export async function deleteAccount(db: Database, claims: UserClaims): Promise<void> {
  await withUserContext(db, claims, (tx) =>
    tx.execute(sql`select app_private.delete_own_account()`),
  );
}

const REAUTHENTICATION_SECONDS = 5 * 60;

/** Whether this session began with a password in the last minutes, for what cannot be undone. */
export function hasRecentPassword(claims: UserClaims, now = Date.now()): boolean {
  const methods = z
    .array(z.looseObject({ method: z.string(), timestamp: z.number() }))
    .safeParse(claims.amr);
  return (
    methods.success &&
    methods.data.some(
      ({ method, timestamp }) =>
        method === "password" && now / 1000 - timestamp < REAUTHENTICATION_SECONDS,
    )
  );
}
