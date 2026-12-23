import "server-only";
import { userClaimsSchema, type UserClaims } from "@studyflow/validation/user-claims";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { getDatabase } from "@/lib/db";
import { getAdminEmails } from "@/lib/env/server";
import { createClient } from "@/lib/supabase/server";
import { isAdminAccount } from "@/services/admin";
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

/** For pages of parents. A student is sent to their own page. */
export async function requireAdult(): Promise<CurrentUser> {
  const user = await requireUser();
  if (isStudentAccount(user)) redirect("/learn");
  return user;
}

/** Whether to offer this user the admin page. A login handed to a child never gets it. */
export const isAdmin = cache(async (user: CurrentUser): Promise<boolean> => {
  const email = user.claims.email;
  const admins = getAdminEmails();
  // The token tells who cannot be one, which saves a query on every page of everyone else.
  if (user.studentMode || typeof email !== "string" || !admins.includes(email.toLowerCase())) {
    return false;
  }
  return isAdminAccount(getDatabase(), user.claims.sub, admins);
});

/** For the admin pages and actions. To everyone else they do not exist. */
export async function requireAdmin(): Promise<CurrentUser> {
  const user = await requireUser();
  if (!(await isAdmin(user))) notFound();
  return user;
}
