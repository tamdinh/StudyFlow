import "server-only";
import { withOwnerRights, type Database, type UserTransaction } from "@studyflow/database";
import { aiProviders, appSettings, auditLog } from "@studyflow/database/schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { eq, sql } from "drizzle-orm";
import type { AiChoice, AiProviderId, AiProviderInput } from "@/lib/ai-providers";

/*
 * Which language model the document worker uses. A key goes into Supabase Vault and is never sent to
 * a browser again. As in `.`, a caller has to check `isAdminAccount` first.
 */

export type SavedAiProvider = {
  provider: AiProviderId;
  model: string;
  baseUrl: string | null;
  hasKey: boolean;
  keyHint: string | null;
};

export async function getAiSettings(
  db: Database,
): Promise<{ choice: AiChoice; providers: SavedAiProvider[] }> {
  const [[settings], rows] = await Promise.all([
    db.select({ choice: appSettings.aiProvider }).from(appSettings),
    db.select().from(aiProviders),
  ]);
  return {
    choice: (settings?.choice ?? null) as AiChoice,
    providers: rows.map((row) => ({
      provider: row.provider as AiProviderId,
      model: row.model,
      baseUrl: row.baseUrl,
      hasKey: row.secretId !== null,
      keyHint: row.keyHint,
    })),
  };
}

/** Enough to recognise a key by, and nothing of a short one. */
const hintOf = (key: string) => (key.length >= 12 ? key.slice(-4) : null);

const findProvider = async (tx: Database | UserTransaction, provider: AiProviderId) =>
  (await tx.select().from(aiProviders).where(eq(aiProviders.provider, provider)))[0];

const readSecret = async (tx: Database | UserTransaction, id: string) => {
  const [row] = await tx.execute<{ key: string | null }>(
    sql`select decrypted_secret as key from vault.decrypted_secrets where id = ${id}`,
  );
  return row?.key ?? null;
};

/** Returns the secret's id. */
async function storeSecret(tx: UserTransaction, id: string | null, key: string): Promise<string> {
  try {
    if (id) {
      await tx.execute(sql`select vault.update_secret(${id}::uuid, ${key})`);
      return id;
    }
    const [row] = await tx.execute<{ id: string }>(sql`select vault.create_secret(${key}) as id`);
    return row!.id;
  } catch (error) {
    // A failed query's message lists its values, and this one must not reach a log.
    const cause = error instanceof Error ? error.cause : undefined;
    throw new Error("Could not store the key in Supabase Vault", { cause });
  }
}

/**
 * The key to use with what was entered: the typed one, or else the stored one. The stored key stays
 * with the address that it was entered for, so that a new address cannot be sent it.
 */
function keyFor(
  row: typeof aiProviders.$inferSelect | undefined,
  { provider, apiKey, baseUrl }: AiProviderInput,
): "typed" | "stored" | "none" | "missing" {
  if (apiKey) return "typed";
  const isCompatible = provider === "compatible";
  if (row?.secretId) return isCompatible && row.baseUrl !== baseUrl ? "missing" : "stored";
  // Only a server of one's own may ask for no key.
  return isCompatible ? "none" : "missing";
}

/** Stores what was entered and lets the worker use it from its next document on. */
export function saveAiProvider(
  db: Database,
  claims: UserClaims,
  input: AiProviderInput,
): Promise<"saved" | "key_required"> {
  return withOwnerRights(db, claims, async (tx) => {
    const row = await findProvider(tx, input.provider);
    const source = keyFor(row, input);
    if (source === "missing") return "key_required";
    const key =
      source === "typed"
        ? {
            secretId: await storeSecret(tx, row?.secretId ?? null, input.apiKey),
            keyHint: hintOf(input.apiKey),
          }
        : {};
    const values = {
      model: input.model,
      baseUrl: input.provider === "compatible" ? input.baseUrl : null,
      ...key,
    };
    const [saved] = await tx
      .insert(aiProviders)
      .values({ provider: input.provider, ...values })
      .onConflictDoUpdate({ target: aiProviders.provider, set: values })
      .returning({ id: aiProviders.id });
    await tx.update(appSettings).set({ aiProvider: input.provider });
    await tx.insert(auditLog).values({
      actorId: claims.sub,
      action: source === "typed" ? "set_key" : "update",
      tableName: "ai_providers",
      recordId: saved!.id,
    });
    return "saved";
  });
}

/** Documents are read by simple rules from now on. Keys stay stored. */
export async function turnAiOff(db: Database, claims: UserClaims): Promise<void> {
  await withOwnerRights(db, claims, (tx) => tx.update(appSettings).set({ aiProvider: "none" }));
}

/** Forgets the provider and its key. If it was in use, AI is off afterwards. */
export async function removeAiProvider(
  db: Database,
  claims: UserClaims,
  provider: AiProviderId,
): Promise<void> {
  await withOwnerRights(db, claims, async (tx) => {
    const [row] = await tx
      .delete(aiProviders)
      .where(eq(aiProviders.provider, provider))
      .returning({ id: aiProviders.id, secretId: aiProviders.secretId });
    if (!row) return;
    if (row.secretId) await tx.execute(sql`delete from vault.secrets where id = ${row.secretId}`);
    await tx
      .update(appSettings)
      .set({ aiProvider: "none" })
      .where(eq(appSettings.aiProvider, provider));
    await tx.insert(auditLog).values({
      actorId: claims.sub,
      action: "delete",
      tableName: "ai_providers",
      recordId: row.id,
    });
  });
}

/** What a connection test of the entered values has to use. */
export async function keyForTest(
  db: Database,
  input: AiProviderInput,
): Promise<{ apiKey: string } | "key_required"> {
  const row = await findProvider(db, input.provider);
  const source = keyFor(row, input);
  if (source === "missing") return "key_required";
  if (source === "typed") return { apiKey: input.apiKey };
  if (source === "none") return { apiKey: "none" };
  const stored = await readSecret(db, row!.secretId!);
  return stored ? { apiKey: stored } : "key_required";
}
