import { ConfirmAction } from "@/components/confirm-action";
import { getMessages } from "@/lib/i18n";
import type { OpenInvitation } from "@/services/invitations";
import { revokeInvitationAction } from "./actions";

const date = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });

/** Links that were created and can still be used. The links themselves are not stored. */
export function OpenInvitations({ invitations }: { invitations: OpenInvitation[] }) {
  const { invite } = getMessages();
  if (invitations.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">{invite.open}</h3>
      <ul className="divide-y rounded-md border bg-card">
        {invitations.map(({ id, kind, groupName, expiresAt }) => (
          <li key={id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2">
            <span className="text-sm">
              {groupName ? invite.forGroup(groupName) : invite.kinds[kind]}
              <span className="text-muted-foreground">
                {" "}
                · {invite.until(date.format(expiresAt))}
              </span>
            </span>
            <ConfirmAction
              size="sm"
              label={invite.revoke}
              title={invite.revokeTitle}
              hint={invite.revokeHint}
              action={revokeInvitationAction.bind(null, id)}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}
