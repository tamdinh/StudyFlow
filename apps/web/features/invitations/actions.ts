"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdult, requireUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import type { ActionResult } from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";
import { isInviteToken } from "@/lib/invite-path";
import {
  acceptInvitation,
  createInvitation,
  revokeInvitation,
  type InvitationTarget,
} from "@/services/invitations";

const targetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.enum(["family_parent", "family_student"]), familyId: z.uuid() }),
  z.object({ kind: z.literal("teacher"), groupId: z.uuid().nullable() }),
]);

/** The token of the new link, or null. The database checks that the family or group is theirs. */
export async function createInvitationAction(input: InvitationTarget): Promise<string | null> {
  const { claims } = await requireAdult();
  const target = targetSchema.safeParse(input);
  if (!target.success) return null;
  const token = await createInvitation(getDatabase(), claims, target.data);
  revalidatePath("/", "layout");
  return token;
}

export async function revokeInvitationAction(id: string): Promise<ActionResult> {
  const { claims } = await requireAdult();
  if (!z.uuid().safeParse(id).success || !(await revokeInvitation(getDatabase(), claims, id))) {
    return { ok: false, error: getMessages().form.failed };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function acceptInvitationAction(
  token: string,
  studentId: string | null,
): Promise<ActionResult> {
  const { claims } = await requireUser();
  const { failures } = getMessages().invite;
  if (!isInviteToken(token) || !z.uuid().nullable().safeParse(studentId).success) {
    return { ok: false, error: failures.invalid };
  }
  const result = await acceptInvitation(getDatabase(), claims, token, studentId);
  if (result !== "accepted" && result !== "already") return { ok: false, error: failures[result] };
  revalidatePath("/", "layout");
  return { ok: true };
}
