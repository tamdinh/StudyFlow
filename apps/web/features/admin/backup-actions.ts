"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/current-user";
import {
  backupSettingsSchema,
  GOOGLE_CALLBACK_PATH,
  s3DestinationSchema,
  type BackupSettingsInput,
  type S3DestinationInput,
} from "@/lib/backup";
import { getDatabase } from "@/lib/db";
import { getStorageEnv } from "@/lib/env/server";
import type { ActionResult } from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";
import {
  checkDestination,
  checkGoogle,
  destinationFor,
  disconnectGoogle,
  googleClient,
  requestBackup,
  saveBackupSettings,
} from "@/services/admin/backup";
import { consentUrl } from "@/services/admin/google-drive";
import { GOOGLE_STATE_COOKIE } from "./google-state";

const failed = (error = getMessages().form.failed) => ({ ok: false, error }) as const;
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
    input.data.destination === "s3" &&
    input.data.bucket === own.bucket &&
    input.data.endpoint === own.endpoint.replace(/\/+$/, "");
  if (isOwnBucket) return failed(text.ownBucket);
  const saved = await saveBackupSettings(getDatabase(), claims, input.data);
  if (saved === "secret_required") return failed(text.secretRequired);
  if (saved === "client_secret_required") return failed(text.clientSecretRequired);
  if (saved === "password_required") return failed(text.passwordRequired);
  return done();
}

/** Tries the S3 destination that is in the form, saved or not. */
export async function testBackupDestinationAction(
  values: S3DestinationInput,
): Promise<ActionResult> {
  await requireAdmin();
  const text = getMessages().admin.backup;
  const input = s3DestinationSchema.safeParse(values);
  if (!input.success) return failed(input.error.issues[0]?.message);
  const destination = await destinationFor(getDatabase(), input.data);
  if (destination === "secret_required") return failed(text.secretRequired);
  const status = await checkDestination(destination);
  if (status === null) return { ok: true };
  return failed(status === 0 ? text.noAnswer : text.refused(status));
}

export async function testGoogleDriveAction(): Promise<ActionResult> {
  await requireAdmin();
  const text = getMessages().admin.backup;
  const result = await checkGoogle(getDatabase());
  return result === "ok" ? { ok: true } : failed(text.googleChecks[result]);
}

/**
 * The address of Google's consent page for the saved client. `origin` is the site's address as the
 * browser has it; Google only returns to one that the client lists.
 */
export async function connectGoogleAction(
  origin: string,
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  await requireAdmin();
  const text = getMessages().admin.backup;
  const input = z.url({ protocol: /^https?$/ }).safeParse(origin);
  const client = await googleClient(getDatabase());
  if (!input.success || !client) return failed(text.saveFirst);
  const redirectUri = new URL(GOOGLE_CALLBACK_PATH, input.data).toString();
  const state = randomBytes(24).toString("base64url");
  // Lax: it has to come along when Google sends the browser back.
  (await cookies()).set(GOOGLE_STATE_COOKIE, JSON.stringify({ state, redirectUri }), {
    httpOnly: true,
    sameSite: "lax",
    secure: redirectUri.startsWith("https:"),
    path: GOOGLE_CALLBACK_PATH,
    maxAge: 10 * 60,
  });
  return { ok: true, url: consentUrl(client.clientId, redirectUri, state) };
}

export async function disconnectGoogleAction(): Promise<ActionResult> {
  const { claims } = await requireAdmin();
  await disconnectGoogle(getDatabase(), claims);
  return done();
}

export async function backUpNowAction(): Promise<ActionResult> {
  const { claims } = await requireAdmin();
  const text = getMessages().admin.backup;
  const result = await requestBackup(getDatabase(), claims);
  if (result === "not_set_up") return failed(text.saveFirst);
  if (result === "not_connected") return failed(text.googleChecks.not_connected);
  if (result === "busy") return failed(text.busy);
  return done();
}
