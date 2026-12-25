"use client";

import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { getMessages } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";
import { callbackUrl } from "./callback-url";
import { authErrorMessage } from "./errors";

export function ResendConfirmation({ email }: { email: string }) {
  const { checkEmail } = getMessages().auth;
  const [result, setResult] = useState<{ sent: boolean; message: string }>();
  const [pending, startTransition] = useTransition();

  const resend = () =>
    startTransition(async () => {
      const { error } = await createClient().auth.resend({
        type: "signup",
        email,
        options: { emailRedirectTo: callbackUrl("confirm") },
      });
      setResult(
        error
          ? { sent: false, message: authErrorMessage(error) }
          : { sent: true, message: checkEmail.resent },
      );
    });

  return (
    <>
      {result && <Alert variant={result.sent ? "info" : "error"}>{result.message}</Alert>}
      <Button variant="outline" onClick={resend} pending={pending} disabled={result?.sent}>
        {checkEmail.resend}
      </Button>
    </>
  );
}
