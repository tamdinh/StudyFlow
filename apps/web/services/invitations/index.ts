import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { withUserContext, type Database } from "@studyflow/database";
import { invitations } from "@studyflow/database/schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";

// The database also knows "teacher", from before the platform was only for families.
const kinds = ["family_parent", "family_student"] as const;
type Kind = (typeof kinds)[number];

export type InvitationTarget = { kind: Kind; familyId: string };

export const INVITATION_DAYS = 7;

// The token is random and long, so a fast hash is enough: there is nothing to guess.
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** Returns the token for the link. It is not stored, so it cannot be shown again. */
export async function createInvitation(
  db: Database,
  claims: UserClaims,
  target: InvitationTarget,
): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await withUserContext(db, claims, (tx) =>
    tx.insert(invitations).values({
      ...target,
      createdBy: claims.sub,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + INVITATION_DAYS * 24 * 60 * 60 * 1000),
    }),
  );
  return token;
}

export type OpenInvitation = {
  id: string;
  kind: Kind;
  familyId: string | null;
  expiresAt: Date;
};

/** Links that still work: the user's own, and those of their families. */
export function listOpenInvitations(db: Database, claims: UserClaims): Promise<OpenInvitation[]> {
  return withUserContext(db, claims, (tx) =>
    tx
      .select({
        id: invitations.id,
        kind: sql<Kind>`${invitations.kind}`,
        familyId: invitations.familyId,
        expiresAt: invitations.expiresAt,
      })
      .from(invitations)
      .where(and(inArray(invitations.kind, kinds), gt(invitations.expiresAt, sql`now()`)))
      .orderBy(asc(invitations.createdAt)),
  );
}

export async function revokeInvitation(
  db: Database,
  claims: UserClaims,
  id: string,
): Promise<boolean> {
  const revoked = await withUserContext(db, claims, (tx) =>
    tx.delete(invitations).where(eq(invitations.id, id)).returning({ id: invitations.id }),
  );
  return revoked.length > 0;
}

export type InvitationOffer = { kind: Kind; inviterName: string; familyName: string };

/** Null when the link is unknown, used, revoked or expired. */
export async function findInvitation(
  db: Database,
  claims: UserClaims,
  token: string,
): Promise<InvitationOffer | null> {
  const [offer] = await withUserContext(db, claims, (tx) =>
    tx.execute<InvitationOffer>(sql`
      select kind, inviter_name as "inviterName", target_name as "familyName"
      from app_private.find_invitation(${hashToken(token)})`),
  );
  return offer ?? null;
}

export type AcceptResult = "accepted" | "already" | "invalid" | "wrong_account" | "has_family";

export async function acceptInvitation(
  db: Database,
  claims: UserClaims,
  token: string,
): Promise<AcceptResult> {
  const [row] = await withUserContext(db, claims, (tx) =>
    tx.execute<{ result: AcceptResult }>(sql`
      select app_private.accept_invitation(${hashToken(token)}, null) as result`),
  );
  return row!.result;
}
