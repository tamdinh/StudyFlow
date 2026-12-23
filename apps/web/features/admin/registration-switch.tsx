"use client";

import { useOptimistic, useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { getMessages } from "@/lib/i18n";
import { setRegistrationOpenAction } from "./actions";

export function RegistrationSwitch({ open }: { open: boolean }) {
  const { admin, form } = getMessages();
  const [shown, setShown] = useOptimistic(open);
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  const change = (next: boolean) =>
    startTransition(async () => {
      setShown(next);
      const result = await setRegistrationOpenAction(next).catch(
        () => ({ ok: false, error: form.failed }) as const,
      );
      setError(result.ok ? undefined : result.error);
    });

  return (
    <div className="flex flex-col items-start gap-1 sm:items-end">
      <label className="flex min-h-11 cursor-pointer items-center gap-3 font-semibold">
        <input
          type="checkbox"
          className="size-5.5 shrink-0 accent-primary"
          checked={shown}
          disabled={pending}
          onChange={(event) => change(event.target.checked)}
        />
        {admin.allowRegistration}
      </label>
      {!shown && <p className="text-sm text-muted-foreground">{admin.registrationClosedHint}</p>}
      {error && <Alert variant="error">{error}</Alert>}
    </div>
  );
}
