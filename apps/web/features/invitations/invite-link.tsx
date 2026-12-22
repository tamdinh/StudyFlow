"use client";

import { useId, useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getMessages } from "@/lib/i18n";
import { invitePath } from "@/lib/invite-path";
import type { InvitationTarget } from "@/services/invitations";
import { createInvitationAction } from "./actions";

type InviteLinkProps = { label: string; hint: string; target: InvitationTarget };

/** Creates a link and shows it once, for the user to send in the way they like. */
export function InviteLink({ label, hint, target }: InviteLinkProps) {
  const { form, invite } = getMessages();
  const id = useId();
  const [link, setLink] = useState<string>();
  const [status, setStatus] = useState<"failed" | "copied">();
  const [pending, startTransition] = useTransition();

  const create = () =>
    startTransition(async () => {
      const token = await createInvitationAction(target).catch(() => null);
      setStatus(token ? undefined : "failed");
      if (token) setLink(window.location.origin + invitePath(token));
    });

  if (!link) {
    return (
      <div className="flex flex-col gap-2">
        {status === "failed" && <Alert variant="error">{form.failed}</Alert>}
        <Button
          variant="outline"
          size="sm"
          onClick={create}
          disabled={pending}
          className="self-start"
        >
          {label}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 rounded-md border bg-accent p-4">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <div className="flex gap-2">
        <Input id={id} readOnly value={link} onFocus={(event) => event.target.select()} />
        <Button
          onClick={() =>
            navigator.clipboard.writeText(link).then(
              () => setStatus("copied"),
              // Without permission the link can still be selected and copied by hand.
              () => document.getElementById(id)?.focus(),
            )
          }
        >
          {status === "copied" ? invite.copied : invite.copy}
        </Button>
      </div>
      <p className="text-sm">{hint}</p>
    </div>
  );
}
