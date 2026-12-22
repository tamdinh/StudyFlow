"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { FormField } from "@/components/form-field";
import { SubmitButton } from "@/components/submit-button";
import { Alert } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { getMessages } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";
import { callbackUrl } from "./callback-url";
import { authErrorMessage } from "./errors";
import { forgotPasswordSchema } from "./schemas";

export function ForgotPasswordForm() {
  const { auth, fields } = getMessages();
  const [sentTo, setSentTo] = useState<string>();
  const { register, handleSubmit, setError, formState } = useForm({
    resolver: zodResolver(forgotPasswordSchema),
  });
  const { errors, isSubmitting } = formState;

  const onSubmit = handleSubmit(async ({ email }) => {
    const { error } = await createClient().auth.resetPasswordForEmail(email, {
      redirectTo: callbackUrl("reset"),
    });
    if (error) setError("root", { message: authErrorMessage(error) });
    else setSentTo(email);
  });

  // Worded so that it does not reveal whether the address has an account.
  if (sentTo) return <Alert>{auth.checkEmail.reset(sentTo)}</Alert>;

  return (
    <form method="post" noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
      {errors.root && <Alert variant="error">{errors.root.message}</Alert>}
      <p className="text-sm text-muted-foreground">{auth.forgot.description}</p>
      <FormField label={fields.email} error={errors.email?.message}>
        {(control) => (
          <Input type="email" autoComplete="email" {...control} {...register("email")} />
        )}
      </FormField>
      <SubmitButton pending={isSubmitting}>{auth.forgot.submit}</SubmitButton>
    </form>
  );
}
