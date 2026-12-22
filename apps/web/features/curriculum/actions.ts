"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdult } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { displayNameSchema, type ActionResult } from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";
import {
  curriculumEntrySchema,
  curriculumKinds,
  type CurriculumEntry,
  type CurriculumKind,
} from "@/lib/question-schemas";
import {
  addToCurriculum,
  deleteFromCurriculum,
  renameInCurriculum,
  type ChangeResult,
} from "@/services/curriculum";

const targetSchema = z.object({ kind: z.enum(curriculumKinds), id: z.uuid() });

function finish(result: ChangeResult): ActionResult {
  const { curriculum, form } = getMessages();
  if (result === "done") {
    revalidatePath("/", "layout");
    return { ok: true };
  }
  const errors = { exists: curriculum.exists, inUse: curriculum.inUse, notFound: form.failed };
  return { ok: false, error: errors[result] };
}

export async function addToCurriculumAction(input: CurriculumEntry): Promise<ActionResult> {
  const { claims } = await requireAdult();
  const entry = curriculumEntrySchema.safeParse(input);
  if (!entry.success) return finish("notFound");
  return finish(await addToCurriculum(getDatabase(), claims, entry.data));
}

export async function renameInCurriculumAction(
  kind: CurriculumKind,
  id: string,
  newName: string,
): Promise<ActionResult> {
  const { claims } = await requireAdult();
  const target = targetSchema.safeParse({ kind, id });
  const name = displayNameSchema.safeParse(newName);
  if (!target.success || !name.success) return finish("notFound");
  return finish(
    await renameInCurriculum(getDatabase(), claims, target.data.kind, target.data.id, name.data),
  );
}

export async function deleteFromCurriculumAction(
  kind: CurriculumKind,
  id: string,
): Promise<ActionResult> {
  const { claims } = await requireAdult();
  const target = targetSchema.safeParse({ kind, id });
  if (!target.success) return finish("notFound");
  return finish(
    await deleteFromCurriculum(getDatabase(), claims, target.data.kind, target.data.id),
  );
}
