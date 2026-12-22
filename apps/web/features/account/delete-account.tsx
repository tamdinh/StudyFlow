"use client";

import { useState } from "react";
import { ConfirmAction } from "@/components/confirm-action";
import { FormField } from "@/components/form-field";
import { Input } from "@/components/ui/input";
import { authErrorMessage } from "@/features/auth/errors";
import type { ActionResult } from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";
import { deleteAccountAction } from "./actions";

export function DeleteAccount({ email, hint }: { email: string; hint: string }) {
  const { account, fields } = getMessages();
  const [password, setPassword] = useState("");

  // Logging in again gives this session a fresh password time, which the server checks.
  const deleteAccount = async (): Promise<ActionResult> => {
    const { error } = await createClient().auth.signInWithPassword({ email, password });
    if (error) return { ok: false, error: authErrorMessage(error) };
    return deleteAccountAction();
  };

  return (
    <ConfirmAction
      label={account.delete}
      title={account.deleteTitle}
      hint={hint}
      action={deleteAccount}
      returnTo="/"
    >
      <FormField label={fields.password}>
        {(control) => (
          <Input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            {...control}
          />
        )}
      </FormField>
    </ConfirmAction>
  );
}
