import { randomUUID } from "node:crypto";
import { createDatabase } from "@studyflow/database";
import { auditLog, backupRuns, backupSettings } from "@studyflow/database/schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { localDatabaseUrl } from "../../../../packages/database/test/local-database.ts";
import { backupSettingsSchema, type BackupSettingsInput } from "@/lib/backup";
import {
  checkGoogle,
  connectGoogle,
  destinationFor,
  disconnectGoogle,
  getBackups,
  googleClient,
  requestBackup,
  saveBackupSettings,
} from "./backup";
import { consentUrl } from "./google-drive";

const { db, close } = createDatabase(localDatabaseUrl(), { maxConnections: 3 });
const admin: UserClaims = { sub: randomUUID(), role: "authenticated" };

type OfKind<Kind> = Extract<BackupSettingsInput, { destination: Kind }>;

const input: OfKind<"s3"> = {
  destination: "s3",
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
    select unnest(array[secret_key_id, password_id, google_client_secret_id, google_token_id])
    from public.backup_settings)`);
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

const drive: OfKind<"google_drive"> = {
  destination: "google_drive",
  folder: "StudyFlow",
  clientId: "client-id",
  clientSecret: "client-secret",
  password: "a long backup password",
  frequency: "off",
  hour: 2,
  keep: 14,
};

/** Google's token service and Drive's `about`, without Google. */
function fakeGoogle(calls: { url: string; body: string }[] = []) {
  return ((url: string, init?: RequestInit) => {
    const body = init?.body instanceof URLSearchParams ? init.body.toString() : "";
    calls.push({ url, body });
    if (url.includes("/token")) {
      return Promise.resolve(Response.json({ access_token: "access", refresh_token: "refresh" }));
    }
    return Promise.resolve(Response.json({ user: { emailAddress: "parent@example.com" } }));
  }) as typeof fetch;
}

describe("Google Drive as the destination", () => {
  beforeAll(clear);

  it("asks for lasting access to the app's own files only", () => {
    const url = new URL(consentUrl("client-id", "https://app.example/back", "state"));
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      scope: "https://www.googleapis.com/auth/drive.file",
      access_type: "offline",
      prompt: "consent",
      redirect_uri: "https://app.example/back",
      state: "state",
    });
  });

  it("needs a client, and an account before it can back up", async () => {
    expect(await saveBackupSettings(db, admin, { ...drive, clientSecret: "" })).toBe(
      "client_secret_required",
    );
    expect(await saveBackupSettings(db, admin, drive)).toBe("saved");
    expect(await requestBackup(db, admin)).toBe("not_connected");
    expect(await checkGoogle(db, fakeGoogle())).toBe("not_connected");
    expect(await googleClient(db)).toEqual({
      clientId: "client-id",
      clientSecret: "client-secret",
    });
  });

  it("keeps the access in Vault and never gives it back", async () => {
    const calls: { url: string; body: string }[] = [];
    const redirect = "https://app.example/admin/backup/google";
    expect(await connectGoogle(db, admin, "a-code", redirect, fakeGoogle(calls))).toBe(true);
    expect(calls[0]?.body).toContain("code=a-code");

    const saved = await getBackups(db);
    expect(saved.settings).toMatchObject({ googleEmail: "parent@example.com" });
    expect(JSON.stringify(saved)).not.toContain("refresh");
    expect(JSON.stringify(saved)).not.toContain("client-secret");
    expect(await checkGoogle(db, fakeGoogle())).toBe("ok");
    expect(await requestBackup(db, admin)).toBe("queued");
  });

  it("forgets the access when it is taken back or the client changes", async () => {
    const calls: { url: string; body: string }[] = [];
    await disconnectGoogle(db, admin, fakeGoogle(calls));
    expect(calls).toEqual([{ url: "https://oauth2.googleapis.com/revoke", body: "token=refresh" }]);
    expect((await row()).googleTokenId).toBeNull();

    await connectGoogle(db, admin, "a-code", "https://app.example/back", fakeGoogle());
    // The same client, with its secret left empty, keeps both.
    await saveBackupSettings(db, admin, { ...drive, clientSecret: "", password: "" });
    expect((await row()).googleTokenId).not.toBeNull();
    // Another client needs its own secret, and the access was not given to it.
    const other = { ...drive, clientId: "another", clientSecret: "", password: "" };
    expect(await saveBackupSettings(db, admin, other)).toBe("client_secret_required");
    await saveBackupSettings(db, admin, { ...other, clientSecret: "its-secret" });
    expect(await row()).toMatchObject({ googleTokenId: null, googleEmail: null });
  });

  it("does not connect when Google refuses", async () => {
    const refusing = (() => Promise.resolve(new Response("{}", { status: 400 }))) as typeof fetch;
    expect(await connectGoogle(db, admin, "a-code", "https://app.example/back", refusing)).toBe(
      false,
    );
    expect((await row()).googleTokenId).toBeNull();
  });
});
