"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { getAdminEmails } from "@/lib/env/server";
import type { ActionResult } from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";
import { deleteAccountAsAdmin, setAccountLocked, setRegistrationOpen } from "@/services/admin";
import { getStorage } from "@/services/files/storage";

const failed = (error = getMessages().form.failed): ActionResult => ({ ok: false, error });

export async function setAccountLockedAction(
  userId: string,
  locked: boolean,
): Promise<ActionResult> {
  const { claims } = await requireAdmin();
  const input = z.object({ userId: z.uuid(), locked: z.boolean() }).safeParse({ userId, locked });
  if (!input.success) return failed();
  const done = await setAccountLocked(getDatabase(), claims, userId, locked, getAdminEmails());
  revalidatePath("/admin");
  return done ? { ok: true } : failed();
}

export async function deleteUserAction(userId: string, email: string): Promise<ActionResult> {
  const { claims } = await requireAdmin();
  const input = z.object({ userId: z.uuid(), email: z.string() }).safeParse({ userId, email });
  if (!input.success) return failed();
  const deletion = await deleteAccountAsAdmin(
    getDatabase(),
    claims,
    userId,
    email,
    getAdminEmails(),
  );
  if (deletion.status === "wrong_email") return failed(getMessages().admin.wrongEmail);
  if (deletion.status === "refused") return failed();
  const storage = getStorage();
  // The account is gone either way, so a file that could not be deleted is only reported.
  const results = await Promise.allSettled(deletion.files.map((key) => storage?.delete(key)));
  const left = deletion.files.filter((_, index) => results[index]?.status === "rejected");
  if (left.length > 0) console.error("Files of a deleted account remain in storage:", left);
  revalidatePath("/admin");
  return { ok: true };
}

export async function setRegistrationOpenAction(open: boolean): Promise<ActionResult> {
  const { claims } = await requireAdmin();
  if (!z.boolean().safeParse(open).success) return failed();
  await setRegistrationOpen(getDatabase(), claims, open);
  revalidatePath("/admin");
  return { ok: true };
}
