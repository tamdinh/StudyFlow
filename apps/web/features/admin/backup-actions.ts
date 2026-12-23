"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/current-user";
import {
  backupDestinationSchema,
  backupSettingsSchema,
  type BackupDestinationInput,
  type BackupSettingsInput,
} from "@/lib/backup";
import { getDatabase } from "@/lib/db";
import { getStorageEnv } from "@/lib/env/server";
import type { ActionResult } from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";
import {
  checkDestination,
  destinationFor,
  requestBackup,
  saveBackupSettings,
} from "@/services/admin/backup";

const failed = (error = getMessages().form.failed): ActionResult => ({ ok: false, error });
const done = (): ActionResult => {
  revalidatePath("/admin/backup");
  return { ok: true };
};

export async function saveBackupSettingsAction(values: BackupSettingsInput): Promise<ActionResult> {
  const { claims } = await requireAdmin();
  const text = getMessages().admin.backup;
  const input = backupSettingsSchema.safeParse(values);
  if (!input.success) return failed(input.error.issues[0]?.message);
  const own = getStorageEnv();
  // A backup inside what it backs up is lost with it, and would be copied again and again.
  const isOwnBucket =
    own &&
    input.data.bucket === own.bucket &&
    input.data.endpoint === own.endpoint.replace(/\/+$/, "");
  if (isOwnBucket) return failed(text.ownBucket);
  const saved = await saveBackupSettings(getDatabase(), claims, input.data);
  if (saved === "secret_required") return failed(text.secretRequired);
  if (saved === "password_required") return failed(text.passwordRequired);
  return done();
}

/** Tries the destination that is in the form, saved or not. */
export async function testBackupDestinationAction(
  values: BackupDestinationInput,
): Promise<ActionResult> {
  await requireAdmin();
  const text = getMessages().admin.backup;
  const input = backupDestinationSchema.safeParse(values);
  if (!input.success) return failed(input.error.issues[0]?.message);
  const destination = await destinationFor(getDatabase(), input.data);
  if (destination === "secret_required") return failed(text.secretRequired);
  const status = await checkDestination(destination);
  if (status === null) return { ok: true };
  return failed(status === 0 ? text.noAnswer : text.refused(status));
}

export async function backUpNowAction(): Promise<ActionResult> {
  const { claims } = await requireAdmin();
  const text = getMessages().admin.backup;
  const result = await requestBackup(getDatabase(), claims);
  if (result === "not_set_up") return failed(text.saveFirst);
  if (result === "busy") return failed(text.busy);
  return done();
}
