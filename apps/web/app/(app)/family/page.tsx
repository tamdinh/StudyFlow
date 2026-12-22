import type { Metadata } from "next";
import Link from "next/link";
import { ConfirmAction } from "@/components/confirm-action";
import { buttonVariants } from "@/components/ui/button";
import { removeParentAction } from "@/features/family/actions";
import { InviteLink } from "@/features/invitations/invite-link";
import { OpenInvitations } from "@/features/invitations/open-invitations";
import { requireAdult } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { listFamilies } from "@/services/families";
import { listOpenInvitations } from "@/services/invitations";

const { dashboard, family: text } = getMessages();

export const metadata: Metadata = { title: text.title };

export default async function FamilyPage() {
  const { claims } = await requireAdult();
  const db = getDatabase();
  const [families, invitations] = await Promise.all([
    listFamilies(db, claims),
    listOpenInvitations(db, claims),
  ]);
  return (
    <>
      <h1 className="text-2xl font-semibold">{text.title}</h1>
      {families.length === 0 && (
        <div className="flex flex-col gap-4 rounded-lg border border-dashed bg-card p-6">
          <p className="text-muted-foreground">{text.none}</p>
          <Link href="/students/new" className={buttonVariants({ className: "self-start" })}>
            {dashboard.addChild}
          </Link>
        </div>
      )}
      {families.map((family) => {
        const iAmOwner = family.adults.some(
          (adult) => adult.isOwner && adult.userId === claims.sub,
        );
        return (
          <section
            key={family.id}
            aria-label={family.name}
            className="flex max-w-2xl flex-col gap-5 rounded-lg border bg-card p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold wrap-anywhere">{family.name}</h2>
              <Link
                href={`/students/new?family=${family.id}`}
                className={buttonVariants({ size: "sm" })}
              >
                {dashboard.addChild}
              </Link>
            </div>
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-medium">{text.adults}</h3>
              <ul className="divide-y rounded-md border">
                {family.adults.map(({ userId, displayName, isOwner }) => {
                  const isMe = userId === claims.sub;
                  const labels = [isMe && text.you, isOwner && text.owner].filter(Boolean);
                  return (
                    <li
                      key={userId}
                      className="flex min-h-13 flex-wrap items-center justify-between gap-3 px-4 py-2"
                    >
                      <span className="wrap-anywhere">
                        {displayName}
                        {labels.length > 0 && (
                          <span className="text-sm text-muted-foreground">
                            {" "}
                            · {labels.join(", ")}
                          </span>
                        )}
                      </span>
                      {!isOwner && (isMe || iAmOwner) && (
                        <ConfirmAction
                          size="sm"
                          label={isMe ? text.leave : text.remove}
                          title={
                            isMe ? text.leaveTitle(family.name) : text.removeTitle(displayName)
                          }
                          hint={isMe ? text.leaveHint : text.removeHint}
                          action={removeParentAction.bind(null, family.id, userId)}
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
            <InviteLink
              label={text.inviteParent}
              hint={text.inviteParentHint}
              target={{ kind: "family_parent", familyId: family.id }}
            />
            <InviteLink
              label={text.inviteStudent}
              hint={text.inviteStudentHint}
              target={{ kind: "family_student", familyId: family.id }}
            />
            <OpenInvitations
              invitations={invitations.filter(({ familyId }) => familyId === family.id)}
            />
          </section>
        );
      })}
    </>
  );
}
