import "server-only";
import { userClaimsSchema, type UserClaims } from "@studyflow/validation/user-claims";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDatabase } from "@/lib/db";
import { createClient } from "@/lib/supabase/server";
import { getProfile, type Profile } from "@/services/identity";
import { getStudentMode, type StudentMode } from "@/services/student-mode";

export type CurrentUser = {
  claims: UserClaims;
  profile: Profile;
  /** Set when a parent has handed this login to a child. */
  studentMode: StudentMode | null;
};

/** The signed-in user, or null. Looked up once per request. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = userClaimsSchema.safeParse(data?.claims);
  if (!claims.success) return null;
  const db = getDatabase();
  const [profile, studentMode] = await Promise.all([
    getProfile(db, claims.data),
    getStudentMode(db, claims.data),
  ]);
  return profile && { claims: claims.data, profile, studentMode };
});

/** Where a child is sent who opens one of the parent's pages. */
export const studentModePath = ({ studentId }: StudentMode) =>
  studentId ? `/learn/${studentId}` : "/unlock";

/**
 * Every page and action that needs a login calls one of these itself; a layout is not an access
 * check. This one also lets in a child who uses a parent's login, so what follows has to look at
 * `studentMode`. Use `requireUser` for everything that is not part of learning.
 */
export async function requireLogin(): Promise<CurrentUser> {
  return (await getCurrentUser()) ?? redirect("/login");
}

export async function requireUser(): Promise<CurrentUser> {
  const user = await requireLogin();
  if (user.studentMode) redirect(studentModePath(user.studentMode));
  return user;
}

export const isStudentAccount = ({ profile }: CurrentUser) => profile.roles.includes("student");

/** For pages of parents and teachers. A student is sent to their own page. */
export async function requireAdult(): Promise<CurrentUser> {
  const user = await requireUser();
  if (isStudentAccount(user)) redirect("/learn");
  return user;
}
