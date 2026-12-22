"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdult, requireUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { groupSchema, type ActionResult, type GroupInput } from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";
import {
  addToGroup,
  createGroup,
  deleteGroup,
  endTeaching,
  removeFromGroup,
} from "@/services/teaching";

const idsSchema = z.array(z.uuid());

function finish(succeeded: boolean): ActionResult {
  if (!succeeded) return { ok: false, error: getMessages().form.failed };
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function createGroupAction(input: GroupInput): Promise<ActionResult> {
  const { claims } = await requireAdult();
  const group = groupSchema.safeParse(input);
  if (!group.success) return finish(false);
  await createGroup(getDatabase(), claims, group.data.name);
  return finish(true);
}

export async function deleteGroupAction(groupId: string): Promise<ActionResult> {
  const { claims } = await requireAdult();
  if (!idsSchema.safeParse([groupId]).success) return finish(false);
  return finish(await deleteGroup(getDatabase(), claims, groupId));
}

export async function addToGroupAction(groupId: string, studentId: string): Promise<ActionResult> {
  const { claims } = await requireAdult();
  if (!idsSchema.safeParse([groupId, studentId]).success) return finish(false);
  await addToGroup(getDatabase(), claims, groupId, studentId);
  return finish(true);
}

export async function removeFromGroupAction(
  groupId: string,
  studentId: string,
): Promise<ActionResult> {
  const { claims } = await requireAdult();
  if (!idsSchema.safeParse([groupId, studentId]).success) return finish(false);
  return finish(await removeFromGroup(getDatabase(), claims, groupId, studentId));
}

/** For the teacher, the student, and the student's parents. */
export async function endTeachingAction(
  teacherId: string,
  studentId: string,
): Promise<ActionResult> {
  const { claims } = await requireUser();
  if (!idsSchema.safeParse([teacherId, studentId]).success) return finish(false);
  return finish(await endTeaching(getDatabase(), claims, teacherId, studentId));
}
