import "server-only";
import { withOwnerRights, type Database } from "@studyflow/database";
import { auditLog, backupRuns, backupSettings } from "@studyflow/database/schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { desc, sql } from "drizzle-orm";
import type { BackupDestinationInput, BackupFrequency, BackupSettingsInput } from "@/lib/backup";
import { fromLocalInput, toLocalInput } from "@/lib/dates";
import { createStorage, type StorageConfig } from "@/services/files/storage";
import { readSecret, storeSecret } from "./vault";

/*
 * Where and when the document worker backs everything up, and what it has done. The secrets go into
 * Supabase Vault and are never sent to a browser again. As in `.`, a caller has to check
 * `isAdminAccount` first.
 */

export type SavedBackupSettings = {
  frequency: BackupFrequency;
  hour: number;
  keep: number;
  endpoint: string;
  region: string;
  bucket: string;
  folder: string;
  accessKeyId: string;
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
        frequency: row.frequency as BackupFrequency,
        hour: row.hour,
        keep: row.keep,
        endpoint: row.endpoint,
        region: row.region,
        bucket: row.bucket,
        folder: row.folder,
        accessKeyId: row.accessKeyId,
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

export function saveBackupSettings(
  db: Database,
  claims: UserClaims,
  input: BackupSettingsInput,
  now = new Date(),
): Promise<"saved" | "secret_required" | "password_required"> {
  return withOwnerRights(db, claims, async (tx) => {
    const [row] = await tx.select().from(backupSettings);
    if (!row && !input.secretKey) return "secret_required";
    if (!row && !input.password) return "password_required";
    const { secretKey, password, ...rest } = input;
    const secretKeyId = secretKey
      ? await storeSecret(tx, row?.secretKeyId ?? null, secretKey)
      : row!.secretKeyId;
    const passwordId = password
      ? await storeSecret(tx, row?.passwordId ?? null, password)
      : row!.passwordId;
    // An unchanged schedule keeps its date, so that saving does not put off a weekly backup.
    const isSameSchedule = row?.frequency === input.frequency && row.hour === input.hour;
    const values = {
      ...rest,
      secretKeyId,
      passwordId,
      ...(password && { passwordVersion: sql`gen_random_uuid()` }),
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
    await tx.insert(auditLog).values({
      actorId: claims.sub,
      action: "update",
      tableName: "backup_settings",
      recordId: saved!.id,
    });
    return "saved";
  });
}

/** Asks the worker for a backup now. */
export function requestBackup(
  db: Database,
  claims: UserClaims,
): Promise<"queued" | "not_set_up" | "busy"> {
  return withOwnerRights(db, claims, async (tx) => {
    if ((await tx.select({ id: backupSettings.id }).from(backupSettings)).length === 0) {
      return "not_set_up";
    }
    // Only one backup can wait or run at a time, which the database holds to.
    const [run] = await tx.insert(backupRuns).values({}).onConflictDoNothing().returning();
    if (!run) return "busy";
    await tx.insert(auditLog).values({
      actorId: claims.sub,
      action: "run",
      tableName: "backup_runs",
      recordId: run.id,
    });
    return "queued";
  });
}

/** The destination as entered, with the stored secret key where none was typed. */
export async function destinationFor(
  db: Database,
  input: BackupDestinationInput,
): Promise<(StorageConfig & { folder: string }) | "secret_required"> {
  let secretAccessKey: string | null = input.secretKey;
  if (!secretAccessKey) {
    const row = await findSettings(db);
    secretAccessKey = row ? await readSecret(db, row.secretKeyId) : null;
  }
  if (!secretAccessKey) return "secret_required";
  const { endpoint, region, bucket, folder, accessKeyId } = input;
  return { endpoint, region, bucket, folder, accessKeyId, secretAccessKey };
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
