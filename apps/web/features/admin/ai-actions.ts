"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { aiProviderIds, aiProviderSchema, type AiProviderInput } from "@/lib/ai-providers";
import { requireAdmin } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import type { ActionResult } from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";
import {
  clearSolver,
  keyForTest,
  removeAiProvider,
  saveAiProvider,
  saveSolver,
  turnAiOff,
} from "@/services/admin/ai";
import { checkAiProvider } from "@/services/admin/ai-check";

const failed = (error = getMessages().form.failed): ActionResult => ({ ok: false, error });
const done = (): ActionResult => {
  revalidatePath("/admin/ai");
  return { ok: true };
};

export async function saveAiProviderAction(values: AiProviderInput): Promise<ActionResult> {
  const { claims } = await requireAdmin();
  const input = aiProviderSchema.safeParse(values);
  if (!input.success) return failed(input.error.issues[0]?.message);
  const saved = await saveAiProvider(getDatabase(), claims, input.data);
  return saved === "saved" ? done() : failed(getMessages().admin.ai.keyRequired);
}

/** The model that suggests answers, when it is not the reading one. */
export async function saveSolverAction(values: AiProviderInput): Promise<ActionResult> {
  const { claims } = await requireAdmin();
  const input = aiProviderSchema.safeParse(values);
  if (!input.success) return failed(input.error.issues[0]?.message);
  const saved = await saveSolver(getDatabase(), claims, input.data);
  return saved === "saved" ? done() : failed(getMessages().admin.ai.keyRequired);
}

export async function clearSolverAction(): Promise<ActionResult> {
  const { claims } = await requireAdmin();
  await clearSolver(getDatabase(), claims);
  return done();
}

/** Tries what is in the form, saved or not. */
export async function testAiProviderAction(values: AiProviderInput): Promise<ActionResult> {
  await requireAdmin();
  const text = getMessages().admin.ai;
  const input = aiProviderSchema.safeParse(values);
  if (!input.success) return failed(input.error.issues[0]?.message);
  const key = await keyForTest(getDatabase(), input.data);
  if (key === "key_required") return failed(text.keyRequired);
  const result = await checkAiProvider({ ...input.data, ...key });
  if (result.ok) return { ok: true };
  const { problem, status, detail } = result;
  return failed(
    [text.problems[problem], detail && text.answer(status, detail)].filter(Boolean).join(" "),
  );
}

export async function turnAiOffAction(): Promise<ActionResult> {
  const { claims } = await requireAdmin();
  await turnAiOff(getDatabase(), claims);
  return done();
}

export async function removeAiProviderAction(provider: string): Promise<ActionResult> {
  const { claims } = await requireAdmin();
  const input = z.enum(aiProviderIds).safeParse(provider);
  if (!input.success) return failed();
  await removeAiProvider(getDatabase(), claims, input.data);
  return done();
}
