import { randomUUID } from "node:crypto";
import { createDatabase } from "@studyflow/database";
import { auditLog, backupRuns, backupSettings } from "@studyflow/database/schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { localDatabaseUrl } from "../../../../packages/database/test/local-database.ts";
import { backupSettingsSchema, type BackupSettingsInput } from "@/lib/backup";
import { destinationFor, getBackups, requestBackup, saveBackupSettings } from "./backup";

const { db, close } = createDatabase(localDatabaseUrl(), { maxConnections: 3 });
const admin: UserClaims = { sub: randomUUID(), role: "authenticated" };

const input: BackupSettingsInput = {
  endpoint: "https://storage.example",
  region: "auto",
  bucket: "backups",
  folder: "studyflow",
  accessKeyId: "key-id",
  secretKey: "the-secret-key",
  password: "a long backup password",
  frequency: "daily",
  hour: 2,
  keep: 14,
};
const unchanged = { ...input, secretKey: "", password: "" };

/** These tests use the same rows as a developer's own settings, so they start from none. */
async function clear() {
  await db.delete(backupRuns);
  await db.execute(sql`delete from vault.secrets where id in (
    select secret_key_id from public.backup_settings
    union select password_id from public.backup_settings)`);
  await db.delete(backupSettings);
}

beforeAll(clear);
afterAll(async () => {
  await clear();
  await db.delete(auditLog).where(eq(auditLog.actorId, admin.sub));
  await close();
});

const row = async () => (await db.select().from(backupSettings))[0]!;

describe("the backup settings", () => {
  it("need the secret key and a password, and never give them back", async () => {
    expect(await requestBackup(db, admin)).toBe("not_set_up");
    expect(await saveBackupSettings(db, admin, unchanged)).toBe("secret_required");
    expect(await saveBackupSettings(db, admin, { ...input, password: "" })).toBe(
      "password_required",
    );
    // Half past ten in the morning in Vietnam, so two o'clock is tomorrow's.
    const now = new Date("2026-05-01T03:30:00Z");
    expect(await saveBackupSettings(db, admin, input, now)).toBe("saved");

    const saved = await getBackups(db);
    expect(saved.settings?.nextRunAt).toEqual(new Date("2026-05-01T19:00:00Z"));
    expect(JSON.stringify(saved)).not.toContain(input.secretKey);
    expect(JSON.stringify(saved)).not.toContain(input.password);
    expect(await destinationFor(db, unchanged)).toMatchObject({
      secretAccessKey: input.secretKey,
    });
  });

  it("keep what is left empty, and the date of an unchanged schedule", async () => {
    const before = await row();
    await saveBackupSettings(db, admin, { ...unchanged, keep: 3 });
    expect(await row()).toMatchObject({
      keep: 3,
      secretKeyId: before.secretKeyId,
      passwordId: before.passwordId,
      passwordVersion: before.passwordVersion,
      nextRunAt: before.nextRunAt,
    });

    // A new password starts a new set of files.
    await saveBackupSettings(db, admin, { ...unchanged, password: "another long password" });
    expect((await row()).passwordVersion).not.toBe(before.passwordVersion);

    await saveBackupSettings(db, admin, { ...unchanged, frequency: "off" });
    expect((await row()).nextRunAt).toBeNull();
  });

  it("queue one backup at a time", async () => {
    expect(await requestBackup(db, admin)).toBe("queued");
    expect(await requestBackup(db, admin)).toBe("busy");
    expect((await getBackups(db)).runs.map(({ status }) => status)).toEqual(["queued"]);
  });

  it("refuse a folder that leads elsewhere, and a short password", () => {
    for (const folder of ["..", "a/../b", "", "a b"]) {
      expect(backupSettingsSchema.safeParse({ ...input, folder }).success).toBe(false);
    }
    expect(backupSettingsSchema.safeParse({ ...input, password: "short" }).success).toBe(false);
    expect(backupSettingsSchema.parse({ ...input, folder: "/a/b/" }).folder).toBe("a/b");
  });
});
