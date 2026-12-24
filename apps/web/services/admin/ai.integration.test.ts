import { randomUUID } from "node:crypto";
import { createDatabase } from "@studyflow/database";
import { aiErrors, aiProviders, appSettings, auditLog } from "@studyflow/database/schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { localDatabaseUrl } from "../../../../packages/database/test/local-database.ts";
import {
  clearSolver,
  getAiSettings,
  keyForTest,
  listAiErrors,
  removeAiProvider,
  saveAiProvider,
  saveSolver,
  turnAiOff,
} from "./ai";

const { db, close } = createDatabase(localDatabaseUrl(), { maxConnections: 3 });
const admin: UserClaims = { sub: randomUUID(), role: "authenticated" };

const secrets = () =>
  db.execute<{ secret: string; decrypted_secret: string }>(sql`
    select secret, decrypted_secret from vault.decrypted_secrets
    where id in (select secret_id from public.ai_providers)`);

const openai = { provider: "openai", model: "a-model", baseUrl: "", apiKey: "" } as const;
const server = {
  provider: "compatible",
  model: "a-model",
  baseUrl: "http://models.example/v1",
  apiKey: "",
} as const;

/** These tests use the same rows as a developer's own settings, so they start from none. */
async function clear() {
  await removeAiProvider(db, admin, "openai");
  await removeAiProvider(db, admin, "compatible");
  await db.update(appSettings).set({ aiProvider: null });
}

beforeAll(clear);
afterAll(async () => {
  await clear();
  await db.delete(auditLog).where(eq(auditLog.actorId, admin.sub));
  await close();
});

describe("the AI settings", () => {
  it("need a key, and keep it encrypted in Vault", async () => {
    expect(await saveAiProvider(db, admin, openai)).toBe("key_required");
    expect((await getAiSettings(db)).choice).toBeNull();

    const apiKey = "sk-test-0123456789";
    expect(await saveAiProvider(db, admin, { ...openai, apiKey })).toBe("saved");
    const settings = await getAiSettings(db);
    expect(settings).toEqual({
      choice: "openai",
      solver: null,
      subjects: expect.arrayContaining([
        { id: expect.any(String), name: "Tiếng Anh", solver: null },
      ]),
      providers: [
        {
          provider: "openai",
          model: "a-model",
          baseUrl: null,
          hasKey: true,
          keyHint: "6789",
          allowTraining: true,
        },
      ],
    });
    expect(JSON.stringify(settings)).not.toContain(apiKey);
    const [stored] = await secrets();
    expect(stored?.decrypted_secret).toBe(apiKey);
    expect(stored?.secret).not.toContain(apiKey);
  });

  it("keep the key when none is typed, and replace it in place", async () => {
    expect(await saveAiProvider(db, admin, { ...openai, model: "other" })).toBe("saved");
    expect(await keyForTest(db, openai)).toEqual({ apiKey: "sk-test-0123456789" });

    await saveAiProvider(db, admin, { ...openai, apiKey: "short" });
    expect((await getAiSettings(db)).providers[0]).toMatchObject({ keyHint: null });
    expect((await secrets()).map((row) => row.decrypted_secret)).toEqual(["short"]);
  });

  it("do not send a stored key to a new address", async () => {
    // A server of one's own may need no key at all.
    expect(await saveAiProvider(db, admin, server)).toBe("saved");
    expect(await keyForTest(db, server)).toEqual({ apiKey: "none" });
    await saveAiProvider(db, admin, { ...server, apiKey: "server-key" });

    const elsewhere = { ...server, baseUrl: "http://elsewhere.example/v1" };
    expect(await saveAiProvider(db, admin, elsewhere)).toBe("key_required");
    expect(await keyForTest(db, elsewhere)).toBe("key_required");
    expect(await saveAiProvider(db, admin, { ...elsewhere, apiKey: "new-key" })).toBe("saved");
  });

  it("can be turned off, and forgotten together with the key", async () => {
    await turnAiOff(db, admin);
    expect((await getAiSettings(db)).choice).toBe("none");

    await saveAiProvider(db, admin, openai);
    const ids = (await db.select({ id: aiProviders.secretId }).from(aiProviders)).map(
      (row) => row.id!,
    );
    await removeAiProvider(db, admin, "openai");
    // It was in use, so AI is off now.
    expect((await getAiSettings(db)).choice).toBe("none");
    await removeAiProvider(db, admin, "compatible");
    expect(
      await db.execute(sql`select 1 from vault.secrets where ${inArray(sql`id`, ids)}`),
    ).toHaveLength(0);
  });

  it("leave a trace of who changed them, without the key", async () => {
    const entries = await db
      .select({ action: auditLog.action })
      .from(auditLog)
      .where(eq(auditLog.actorId, admin.sub));
    expect(new Set(entries.map(({ action }) => action))).toEqual(
      new Set(["set_key", "update", "delete"]),
    );
  });
});

describe("the model that suggests answers", () => {
  const solver = { ...openai, model: "a-solver" };
  const english = async () =>
    (await getAiSettings(db)).subjects.find(({ name }) => name === "Tiếng Anh")!;

  it("may be another for one subject, and leaves the default one", async () => {
    try {
      await saveAiProvider(db, admin, { ...openai, apiKey: "sk-test-0123456789" });
      const { id } = await english();
      const own = { ...openai, model: "an-english-model" };
      expect(await saveSolver(db, admin, own, id)).toBe("saved");
      expect((await english()).solver).toEqual({ provider: "openai", model: "an-english-model" });
      expect((await getAiSettings(db)).solver).toBeNull();
      expect(await saveSolver(db, admin, own, randomUUID())).toBe("not_found");

      await clearSolver(db, admin, id);
      expect((await english()).solver).toBeNull();
      // It goes with its provider, and with AI as a whole.
      await saveSolver(db, admin, own, id);
      await turnAiOff(db, admin);
      expect((await english()).solver).toBeNull();
      await saveSolver(db, admin, own, id);
      await removeAiProvider(db, admin, "openai");
      expect((await english()).solver).toBeNull();
    } finally {
      await removeAiProvider(db, admin, "openai");
      await db.update(appSettings).set({ aiProvider: null });
    }
  });

  it("is chosen apart from the reading one, which keeps its own", async () => {
    try {
      expect(await saveSolver(db, admin, solver)).toBe("key_required");
      await saveAiProvider(db, admin, { ...openai, apiKey: "sk-test-0123456789" });
      expect(await saveSolver(db, admin, solver)).toBe("saved");
      expect(await getAiSettings(db)).toMatchObject({
        choice: "openai",
        solver: { provider: "openai", model: "a-solver" },
        providers: [{ provider: "openai", model: "a-model", keyHint: "6789" }],
      });

      // Of another provider: its key is stored, and reading stays where it was.
      expect(await saveSolver(db, admin, { ...server, model: "a-solver" })).toBe("saved");
      expect(await getAiSettings(db)).toMatchObject({
        choice: "openai",
        solver: { provider: "compatible", model: "a-solver" },
      });

      // What is removed suggests no longer, and neither does anything once AI is off.
      await removeAiProvider(db, admin, "compatible");
      expect((await getAiSettings(db)).solver).toBeNull();
      await saveSolver(db, admin, solver);
      await turnAiOff(db, admin);
      expect((await getAiSettings(db)).solver).toBeNull();
      await saveSolver(db, admin, solver);
      await clearSolver(db, admin);
      expect((await getAiSettings(db)).solver).toBeNull();
    } finally {
      await removeAiProvider(db, admin, "openai");
      await removeAiProvider(db, admin, "compatible");
      await db.update(appSettings).set({ aiProvider: null });
    }
  });
});

describe("sending to companies that train", () => {
  it("is allowed until the administrator unticks it, for OpenRouter only", async () => {
    const openrouter = {
      provider: "openrouter",
      model: "a-model",
      baseUrl: "",
      apiKey: "sk-or-0123456789",
    } as const;
    const stored = async () =>
      (await getAiSettings(db)).providers.find(({ provider }) => provider === "openrouter");
    try {
      await saveAiProvider(db, admin, openrouter);
      expect(await stored()).toMatchObject({ allowTraining: true });
      await saveAiProvider(db, admin, { ...openrouter, apiKey: "", allowTraining: false });
      expect(await stored()).toMatchObject({ allowTraining: false });
    } finally {
      await removeAiProvider(db, admin, "openrouter");
      await db.update(appSettings).set({ aiProvider: null });
    }
  });
});

describe("the model's failures", () => {
  it("are listed newest first", async () => {
    const model = `test-${randomUUID()}`;
    const failure = { provider: "openrouter", model, code: "aiSetup", usedRules: true };
    const rows = await db
      .insert(aiErrors)
      .values([
        { ...failure, createdAt: new Date("2999-01-01"), detail: "older" },
        { ...failure, createdAt: new Date("2999-01-02"), detail: "newer" },
      ])
      .returning({ id: aiErrors.id });
    try {
      expect((await listAiErrors(db, 2)).map(({ detail }) => detail)).toEqual(["newer", "older"]);
    } finally {
      await db.delete(aiErrors).where(
        inArray(
          aiErrors.id,
          rows.map(({ id }) => id),
        ),
      );
    }
  });
});
