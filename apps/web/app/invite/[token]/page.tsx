import type { UserClaims } from "@studyflow/validation/user-claims";
import type { Metadata } from "next";
import Link from "@/components/link";
import { redirect } from "next/navigation";
import { PageMessage } from "@/components/page-message";
import { buttonVariants } from "@/components/ui/button";
import { AcceptInvitation } from "@/features/invitations/accept-invitation";
import { getCurrentUser, studentModePath } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { invitePath, isInviteToken } from "@/lib/invite-path";
import { isRegistrationOpen } from "@/services/admin";
import { findInvitation } from "@/services/invitations";

const { auth, invite, nav } = getMessages();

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
  const registrationOpen = await isRegistrationOpen(getDatabase());
  return (
    <PageMessage title={invite.title} description={invite.logIn}>
      {registrationOpen && <p>{invite.registerHint}</p>}
      <div className="flex flex-wrap gap-3 pt-2">
        <Link href={`/login?next=${invitePath(token)}`} className={buttonVariants()}>
          {auth.login.title}
        </Link>
        {registrationOpen && (
          <Link href="/register" className={buttonVariants({ variant: "outline" })}>
            {auth.register.title}
          </Link>
        )}
      </div>
    </PageMessage>
  );
}

async function Offer({ token, claims }: { token: string; claims: UserClaims }) {
  const db = getDatabase();
  const offer = await findInvitation(db, claims, token);
  if (!offer) return <Unusable />;

  return (
    <PageMessage
      title={invite.title}
      description={invite.offers[offer.kind](offer.inviterName, offer.familyName)}
    >
      <AcceptInvitation token={token} />
    </PageMessage>
  );
}

function Unusable() {
  return (
    <PageMessage title={invite.title} description={invite.failures.invalid}>
      <Link href="/family" className={buttonVariants({ className: "self-start" })}>
        {nav.family}
      </Link>
    </PageMessage>
  );
}
