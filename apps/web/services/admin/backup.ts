import "server-only";
import { withOwnerRights, type Database, type UserTransaction } from "@studyflow/database";
import { auditLog, backupRuns, backupSettings } from "@studyflow/database/schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { desc, sql } from "drizzle-orm";
import type {
  BackupDestinationKind,
  BackupFrequency,
  BackupSettingsInput,
  S3DestinationInput,
} from "@/lib/backup";
import { fromLocalInput, toLocalInput } from "@/lib/dates";
import { createStorage, type StorageConfig } from "@/services/files/storage";
import { checkAccount, connectAccount, revokeAccess, type GoogleClient } from "./google-drive";
import { deleteSecret, readSecret, storeSecret } from "./vault";

/*
 * Where and when the document worker backs everything up, and what it has done. The secrets go into
 * Supabase Vault and are never sent to a browser again. As in `.`, a caller has to check
 * `isAdminAccount` first.
 */

export type SavedBackupSettings = {
  destination: BackupDestinationKind;
  frequency: BackupFrequency;
  hour: number;
  keep: number;
  folder: string;
  endpoint: string | null;
  region: string | null;
  bucket: string | null;
  accessKeyId: string | null;
  clientId: string | null;
  /** Of the connected Google account, or null while none is. */
  googleEmail: string | null;
  nextRunAt: Date | null;
};

export type BackupRun = {
  id: string;
  status: "queued" | "running" | "done" | "failed";
  createdAt: Date;
  finishedAt: Date | null;
  sizeBytes: number | null;
  fileCount: number | null;
  errorCode: string | null;
};

const findSettings = async (db: Database) => (await db.select().from(backupSettings))[0];

export async function getBackups(
  db: Database,
): Promise<{ settings: SavedBackupSettings | null; runs: BackupRun[]; lastDone: Date | null }> {
  const [row, runs, [done]] = await Promise.all([
    findSettings(db),
    db
      .select({
        id: backupRuns.id,
        status: backupRuns.status,
        createdAt: backupRuns.createdAt,
        finishedAt: backupRuns.finishedAt,
        sizeBytes: backupRuns.sizeBytes,
        fileCount: sql<number | null>`jsonb_array_length(${backupRuns.files})`,
        errorCode: backupRuns.errorCode,
      })
      .from(backupRuns)
      .orderBy(desc(backupRuns.createdAt))
      .limit(20),
    db
      .select({ finishedAt: backupRuns.finishedAt })
      .from(backupRuns)
      .where(sql`${backupRuns.status} = 'done'`)
      .orderBy(desc(backupRuns.finishedAt))
      .limit(1),
  ]);
  const settings = row
    ? {
        destination: row.destination as BackupDestinationKind,
        frequency: row.frequency as BackupFrequency,
        hour: row.hour,
        keep: row.keep,
        folder: row.folder,
        endpoint: row.endpoint,
        region: row.region,
        bucket: row.bucket,
        accessKeyId: row.accessKeyId,
        clientId: row.googleClientId,
        googleEmail: row.googleTokenId ? row.googleEmail : null,
        nextRunAt: row.nextRunAt,
      }
    : null;
  return { settings, runs: runs as BackupRun[], lastDone: done?.finishedAt ?? null };
}

/** The next time that the clock in Vietnam shows this hour. */
export function nextRun(hour: number, now: Date): Date {
  const today = toLocalInput(now).slice(0, 10);
  const run = fromLocalInput(`${today}T${String(hour).padStart(2, "0")}:00`)!;
  return run > now ? run : new Date(run.getTime() + 24 * 3_600_000);
}

/** A new secret where one was typed, or else the stored one. */
const keepOrStore = async (tx: UserTransaction, id: string | null | undefined, typed: string) =>
  typed ? await storeSecret(tx, id ?? null, typed) : (id ?? null);

export function saveBackupSettings(
  db: Database,
  claims: UserClaims,
  input: BackupSettingsInput,
  now = new Date(),
): Promise<"saved" | "secret_required" | "client_secret_required" | "password_required"> {
  return withOwnerRights(db, claims, async (tx) => {
    const [row] = await tx.select().from(backupSettings);
    if (input.destination === "s3" && !input.secretKey && !row?.secretKeyId) {
      return "secret_required";
    }
    // A client's secret, and the access given to it, belong to that client only.
    const isSameClient =
      input.destination === "google_drive" && row?.googleClientId === input.clientId;
    if (input.destination === "google_drive" && !input.clientSecret) {
      if (!isSameClient || !row.googleClientSecretId) return "client_secret_required";
    }
    if (!row && !input.password) return "password_required";

    const passwordId = (await keepOrStore(tx, row?.passwordId, input.password))!;
    let destination;
    if (input.destination === "s3") {
      const { endpoint, region, bucket, accessKeyId } = input;
      const secretKeyId = await keepOrStore(tx, row?.secretKeyId, input.secretKey);
      destination = { endpoint, region, bucket, accessKeyId, secretKeyId };
    } else {
      const isOtherClient = row?.googleClientId && !isSameClient;
      if (isOtherClient && row.googleTokenId) await deleteSecret(tx, row.googleTokenId);
      destination = {
        googleClientId: input.clientId,
        googleClientSecretId: await keepOrStore(tx, row?.googleClientSecretId, input.clientSecret),
        ...(isOtherClient && { googleTokenId: null, googleEmail: null }),
      };
    }
    // An unchanged schedule keeps its date, so that saving does not put off a weekly backup.
    const isSameSchedule = row?.frequency === input.frequency && row.hour === input.hour;
    const values = {
      ...destination,
      destination: input.destination,
      folder: input.folder,
      frequency: input.frequency,
      hour: input.hour,
      keep: input.keep,
      passwordId,
      ...(input.password && { passwordVersion: sql`gen_random_uuid()` }),
      nextRunAt:
        input.frequency === "off"
          ? null
          : isSameSchedule
            ? row.nextRunAt
            : nextRun(input.hour, now),
    };
    const [saved] = await tx
      .insert(backupSettings)
      .values(values)
      .onConflictDoUpdate({ target: backupSettings.singleton, set: values })
      .returning({ id: backupSettings.id });
    await audit(tx, claims, "update", "backup_settings", saved!.id);
    return "saved";
  });
}

const audit = (
  tx: UserTransaction,
  claims: UserClaims,
  action: string,
  tableName: string,
  recordId: string,
) => tx.insert(auditLog).values({ actorId: claims.sub, action, tableName, recordId });

/** Asks the worker for a backup now. */
export function requestBackup(
  db: Database,
  claims: UserClaims,
): Promise<"queued" | "not_set_up" | "not_connected" | "busy"> {
  return withOwnerRights(db, claims, async (tx) => {
    const [settings] = await tx.select().from(backupSettings);
    if (!settings) return "not_set_up";
    if (settings.destination === "google_drive" && !settings.googleTokenId) return "not_connected";
    // Only one backup can wait or run at a time, which the database holds to.
    const [run] = await tx.insert(backupRuns).values({}).onConflictDoNothing().returning();
    if (!run) return "busy";
    await audit(tx, claims, "run", "backup_runs", run.id);
    return "queued";
  });
}

/** The S3 destination as entered, with the stored secret key where none was typed. */
export async function destinationFor(
  db: Database,
  input: S3DestinationInput,
): Promise<(StorageConfig & { folder: string }) | "secret_required"> {
  let secretAccessKey: string | null = input.secretKey;
  if (!secretAccessKey) {
    const id = (await findSettings(db))?.secretKeyId;
    secretAccessKey = id ? await readSecret(db, id) : null;
  }
  if (!secretAccessKey) return "secret_required";
  const { endpoint, region, bucket, folder, accessKeyId } = input;
  return { endpoint, region, bucket, folder, accessKeyId, secretAccessKey };
}

/** The stored OAuth client, with its secret. Null until one is saved. */
export async function googleClient(db: Database): Promise<GoogleClient | null> {
  const row = await findSettings(db);
  if (!row?.googleClientId || !row.googleClientSecretId) return null;
  const clientSecret = await readSecret(db, row.googleClientSecretId);
  return clientSecret ? { clientId: row.googleClientId, clientSecret } : null;
}

/** Stores the access that the consent gave, for the client that asked for it. */
export async function connectGoogle(
  db: Database,
  claims: UserClaims,
  code: string,
  redirectUri: string,
  request: typeof fetch = fetch,
): Promise<boolean> {
  const client = await googleClient(db);
  const account = client && (await connectAccount(client, code, redirectUri, request));
  if (!account) return false;
  await withOwnerRights(db, claims, async (tx) => {
    const [row] = await tx.select().from(backupSettings);
    const googleTokenId = await storeSecret(tx, row!.googleTokenId, account.refreshToken);
    await tx.update(backupSettings).set({ googleTokenId, googleEmail: account.email });
    await audit(tx, claims, "connect_google", "backup_settings", row!.id);
  });
  return true;
}

export async function disconnectGoogle(
  db: Database,
  claims: UserClaims,
  request: typeof fetch = fetch,
): Promise<void> {
  const token = await withOwnerRights(db, claims, async (tx) => {
    const [row] = await tx.select().from(backupSettings);
    if (!row?.googleTokenId) return null;
    const secret = await readSecret(tx, row.googleTokenId);
    await deleteSecret(tx, row.googleTokenId);
    await tx.update(backupSettings).set({ googleTokenId: null, googleEmail: null });
    await audit(tx, claims, "disconnect_google", "backup_settings", row.id);
    return secret;
  });
  if (token) await revokeAccess(token, request);
}

export async function checkGoogle(
  db: Database,
  request: typeof fetch = fetch,
): Promise<"ok" | "reconnect" | "no_answer" | "not_connected"> {
  const client = await googleClient(db);
  const id = (await findSettings(db))?.googleTokenId;
  const token = id ? await readSecret(db, id) : null;
  return client && token ? checkAccount(client, token, request) : "not_connected";
}

/**
 * Writes, reads and deletes a small file, as backups need all three. Returns null, or the HTTP status
 * that the service refused with, or 0 when it did not answer.
 */
export async function checkDestination({
  folder,
  ...config
}: StorageConfig & { folder: string }): Promise<number | null> {
  const storage = createStorage(config);
  const key = `${folder}/connection-test`;
  try {
    await storage.put(key, new TextEncoder().encode("StudyFlow"), "text/plain");
    await storage.read(key);
    await storage.delete(key);
    return null;
  } catch (error) {
    const status = error instanceof Error ? /answered (\d{3})/.exec(error.message)?.[1] : undefined;
    return Number(status ?? 0);
  }
}
