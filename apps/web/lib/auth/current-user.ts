import "server-only";
import { userClaimsSchema, type UserClaims } from "@studyflow/validation/user-claims";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDatabase } from "@/lib/db";
import { createClient } from "@/lib/supabase/server";
import { getProfile, type Profile } from "@/services/identity";

export type CurrentUser = { claims: UserClaims; profile: Profile };

/** The signed-in user, or null. Looked up once per request. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = userClaimsSchema.safeParse(data?.claims);
  if (!claims.success) return null;
  const profile = await getProfile(getDatabase(), claims.data);
  return profile && { claims: claims.data, profile };
});

/** Every page and action that needs a login calls this itself; a layout is not an access check. */
export async function requireUser(): Promise<CurrentUser> {
  return (await getCurrentUser()) ?? redirect("/login");
}

export const isStudentAccount = ({ profile }: CurrentUser) => profile.roles.includes("student");

/** For pages of parents and teachers. A student is sent to their own page. */
export async function requireAdult(): Promise<CurrentUser> {
  const user = await requireUser();
  if (isStudentAccount(user)) redirect("/learn");
  return user;
}
