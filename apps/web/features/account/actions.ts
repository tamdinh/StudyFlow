"use server";

import { revalidatePath } from "next/cache";
import { isStudentAccount, requireUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import {
  adultAccountSchema,
  studentSchema,
  type ActionResult,
  type AdultAccountInput,
  type StudentInput,
} from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import {
  deleteAccount,
  hasRecentPassword,
  updateAdultAccount,
  updateStudentAccount,
} from "@/services/identity";

const failed = (): ActionResult => ({ ok: false, error: getMessages().form.failed });

export async function updateAdultAccountAction(input: AdultAccountInput): Promise<ActionResult> {
  const user = await requireUser();
  const account = adultAccountSchema.safeParse(input);
  if (isStudentAccount(user) || !account.success) return failed();
  await updateAdultAccount(getDatabase(), user.claims, account.data);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function updateStudentAccountAction(input: StudentInput): Promise<ActionResult> {
  const user = await requireUser();
  const student = studentSchema.safeParse(input);
  if (!isStudentAccount(user) || !student.success) return failed();
  await updateStudentAccount(getDatabase(), user.claims, student.data);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteAccountAction(): Promise<ActionResult> {
  const { claims } = await requireUser();
  if (!hasRecentPassword(claims)) return failed();
  await deleteAccount(getDatabase(), claims);
  // The session ended with the account, so this only clears the cookies.
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  return { ok: true };
}
