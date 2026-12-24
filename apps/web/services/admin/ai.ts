import "server-only";
import { withOwnerRights, type Database, type UserTransaction } from "@studyflow/database";
import {
  aiErrors,
  aiProviders,
  aiSubjectModels,
  appSettings,
  auditLog,
  subjects,
} from "@studyflow/database/schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import type { AiChoice, AiProviderId, AiProviderInput } from "@/lib/ai-providers";
import { deleteSecret, readSecret, storeSecret } from "./vault";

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
  allowTraining: boolean;
};

/** Which model suggests answers, when it is not the one that would otherwise. */
export type SolverChoice = { provider: AiProviderId; model: string } | null;

/** A shared subject, and the model that answers its questions when that is not the default one. */
export type SubjectSolver = { id: string; name: string; solver: SolverChoice };

export async function getAiSettings(db: Database): Promise<{
  choice: AiChoice;
  /** The default model for questions, of any subject without one of its own. */
  solver: SolverChoice;
  subjects: SubjectSolver[];
  providers: SavedAiProvider[];
}> {
  const [[settings], rows, subjectRows] = await Promise.all([
    db
      .select({
        choice: appSettings.aiProvider,
        solverProvider: appSettings.solverProvider,
        solverModel: appSettings.solverModel,
      })
      .from(appSettings),
    db.select().from(aiProviders),
    db
      .select({
        id: subjects.id,
        name: subjects.name,
        provider: aiSubjectModels.provider,
        model: aiSubjectModels.model,
      })
      .from(subjects)
      .leftJoin(aiSubjectModels, eq(aiSubjectModels.subjectId, subjects.id))
      .where(isNull(subjects.ownerId))
      .orderBy(asc(subjects.name)),
  ]);
  return {
    choice: (settings?.choice ?? null) as AiChoice,
    solver:
      settings?.solverProvider && settings.solverModel
        ? { provider: settings.solverProvider as AiProviderId, model: settings.solverModel }
        : null,
    subjects: subjectRows.map(({ id, name, provider, model }) => ({
      id,
      name,
      solver: provider && model ? { provider: provider as AiProviderId, model } : null,
    })),
    providers: rows.map((row) => ({
      provider: row.provider as AiProviderId,
      model: row.model,
      baseUrl: row.baseUrl,
      hasKey: row.secretId !== null,
      keyHint: row.keyHint,
      allowTraining: row.allowTraining,
    })),
  };
}

/** The model's latest failures, newest first, as the worker noted them. */
export function listAiErrors(db: Database, limit = 20) {
  return db.select().from(aiErrors).orderBy(desc(aiErrors.createdAt)).limit(limit);
}

/** Enough to recognise a key by, and nothing of a short one. */
const hintOf = (key: string) => (key.length >= 12 ? key.slice(-4) : null);

const findProvider = async (tx: Database | UserTransaction, provider: AiProviderId) =>
  (await tx.select().from(aiProviders).where(eq(aiProviders.provider, provider)))[0];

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
      allowTraining: input.provider !== "openrouter" || input.allowTraining !== false,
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

const noSolver = { solverProvider: null, solverModel: null };

/**
 * Lets another model suggest answers: by default, or for the questions of one shared subject. A
 * provider that is saved already keeps its reading model and its address; only a typed key replaces
 * the stored one.
 */
export function saveSolver(
  db: Database,
  claims: UserClaims,
  input: AiProviderInput,
  subjectId: string | null = null,
): Promise<"saved" | "key_required" | "not_found"> {
  return withOwnerRights(db, claims, async (tx) => {
    if (subjectId) {
      const [shared] = await tx
        .select({ id: subjects.id })
        .from(subjects)
        .where(and(eq(subjects.id, subjectId), isNull(subjects.ownerId)));
      if (!shared) return "not_found";
    }
    const row = await findProvider(tx, input.provider);
    const baseUrl = row?.baseUrl ?? (input.provider === "compatible" ? input.baseUrl : null);
    const source = keyFor(row, { ...input, baseUrl: baseUrl ?? "" });
    if (source === "missing") return "key_required";
    const key =
      source === "typed"
        ? {
            secretId: await storeSecret(tx, row?.secretId ?? null, input.apiKey),
            keyHint: hintOf(input.apiKey),
          }
        : {};
    const [saved] = await tx
      .insert(aiProviders)
      .values({ provider: input.provider, model: input.model, baseUrl, ...key })
      // Something has to be set for the row to come back.
      .onConflictDoUpdate({ target: aiProviders.provider, set: { baseUrl, ...key } })
      .returning({ id: aiProviders.id });
    if (subjectId) {
      const values = { provider: input.provider, model: input.model };
      await tx
        .insert(aiSubjectModels)
        .values({ subjectId, ...values })
        .onConflictDoUpdate({ target: aiSubjectModels.subjectId, set: values });
    } else {
      await tx
        .update(appSettings)
        .set({ solverProvider: input.provider, solverModel: input.model });
    }
    await tx.insert(auditLog).values({
      actorId: claims.sub,
      action: source === "typed" ? "set_key" : "update",
      tableName: "ai_providers",
      recordId: saved!.id,
    });
    return "saved";
  });
}

/** Forgets such a choice: the default one, or else the reading model, answers again. */
export async function clearSolver(
  db: Database,
  claims: UserClaims,
  subjectId: string | null = null,
): Promise<void> {
  await withOwnerRights(db, claims, async (tx) => {
    if (subjectId) {
      await tx.delete(aiSubjectModels).where(eq(aiSubjectModels.subjectId, subjectId));
    } else {
      await tx.update(appSettings).set(noSolver);
    }
  });
}

/** Documents are read by simple rules from now on, and no model is asked anything. Keys stay stored. */
export async function turnAiOff(db: Database, claims: UserClaims): Promise<void> {
  await withOwnerRights(db, claims, async (tx) => {
    await tx.update(appSettings).set({ aiProvider: "none", ...noSolver });
    await tx.delete(aiSubjectModels);
  });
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
    if (row.secretId) await deleteSecret(tx, row.secretId);
    await tx
      .update(appSettings)
      .set({ aiProvider: "none" })
      .where(eq(appSettings.aiProvider, provider));
    await tx.update(appSettings).set(noSolver).where(eq(appSettings.solverProvider, provider));
    await tx.delete(aiSubjectModels).where(eq(aiSubjectModels.provider, provider));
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
