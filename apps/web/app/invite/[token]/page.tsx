import type { UserClaims } from "@studyflow/validation/user-claims";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PageMessage } from "@/components/page-message";
import { buttonVariants } from "@/components/ui/button";
import { AcceptInvitation } from "@/features/invitations/accept-invitation";
import { getCurrentUser, studentModePath } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { invitePath, isInviteToken } from "@/lib/invite-path";
import { findInvitation } from "@/services/invitations";
import { listManagedStudents } from "@/services/students";

const { auth, dashboard, invite, nav } = getMessages();

// The address is a secret, so it must not reach other sites or search engines.
export const metadata: Metadata = {
  title: invite.title,
  referrer: "no-referrer",
  robots: { index: false },
};

export default async function InvitationPage({ params }: PageProps<"/invite/[token]">) {
  const { token } = await params;
  const user = isInviteToken(token) ? await getCurrentUser() : null;
  if (user?.studentMode) redirect(studentModePath(user.studentMode));
  if (user) return <Offer token={token} claims={user.claims} />;
  if (!isInviteToken(token)) return <Unusable />;
  return (
    <PageMessage title={invite.title} description={invite.logIn}>
      <p>{invite.registerHint}</p>
      <div className="flex flex-wrap gap-3 pt-2">
        <Link href={`/login?next=${invitePath(token)}`} className={buttonVariants()}>
          {auth.login.title}
        </Link>
        <Link href="/register" className={buttonVariants({ variant: "outline" })}>
          {auth.register.title}
        </Link>
      </div>
    </PageMessage>
  );
}

async function Offer({ token, claims }: { token: string; claims: UserClaims }) {
  const db = getDatabase();
  const offer = await findInvitation(db, claims, token);
  if (!offer) return <Unusable />;

  const isTeacher = offer.kind === "teacher";
  const target = isTeacher
    ? offer.targetName
      ? invite.group(offer.targetName)
      : invite.noGroup
    : (offer.targetName ?? "");
  const students = isTeacher ? await listManagedStudents(db, claims) : [];
  return (
    <PageMessage
      title={invite.title}
      description={invite.offers[offer.kind](offer.inviterName, target)}
    >
      {isTeacher && students.length === 0 ? (
        <>
          <p>{invite.addChildFirst}</p>
          <Link href="/students/new" className={buttonVariants({ className: "self-start" })}>
            {dashboard.addChild}
          </Link>
        </>
      ) : (
        <AcceptInvitation
          token={token}
          students={students.map(({ id, displayName }) => ({ id, displayName }))}
        />
      )}
    </PageMessage>
  );
}

function Unusable() {
  return (
    <PageMessage title={invite.title} description={invite.failures.invalid}>
      <Link href="/dashboard" className={buttonVariants({ className: "self-start" })}>
        {nav.dashboard}
      </Link>
    </PageMessage>
  );
}
