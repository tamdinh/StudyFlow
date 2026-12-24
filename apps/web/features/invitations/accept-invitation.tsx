"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { getMessages } from "@/lib/i18n";
import { acceptInvitationAction } from "./actions";

export function AcceptInvitation({ token }: { token: string }) {
  const { form, invite } = getMessages();
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  const accept = () =>
    startTransition(async () => {
      const result = await acceptInvitationAction(token).catch(
        () => ({ ok: false, error: form.failed }) as const,
      );
      if (result.ok) router.push("/family/members");
      else setError(result.error);
    });

  return (
    <div className="flex flex-col gap-4">
      {error && <Alert variant="error">{error}</Alert>}
      <Button onClick={accept} disabled={pending}>
        {invite.accept}
      </Button>
    </div>
  );
}
