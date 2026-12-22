"use client";

import { useState, useTransition } from "react";
import { FormField } from "@/components/form-field";
import { SubmitButton } from "@/components/submit-button";
import { Alert } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { authErrorMessage } from "@/features/auth/errors";
import { useEnter } from "@/features/auth/use-enter";
import { getMessages } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";

/** Logging in replaces the login that was handed to the child with a new one. */
export function UnlockForm({ email }: { email: string }) {
  const { fields, studentMode: text } = getMessages();
  const enter = useEnter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  const unlock = () =>
    startTransition(async () => {
      const { error: failure } = await createClient().auth.signInWithPassword({ email, password });
      if (failure) setError(authErrorMessage(failure));
      else enter();
    });

  return (
    <form
      method="post"
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        unlock();
      }}
    >
      {error && <Alert variant="error">{error}</Alert>}
      <FormField label={fields.password}>
        {(control) => (
          <Input
            {...control}
            type="password"
            // Otherwise a browser that remembers the password would open the door for the child.
            autoComplete="off"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        )}
      </FormField>
      <SubmitButton pending={pending}>{text.unlock}</SubmitButton>
    </form>
  );
}
