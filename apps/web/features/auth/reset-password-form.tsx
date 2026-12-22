"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { FormField } from "@/components/form-field";
import { SubmitButton } from "@/components/submit-button";
import { Alert } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { getMessages } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";
import { authErrorMessage } from "./errors";
import { resetPasswordSchema } from "./schemas";
import { useEnter } from "./use-enter";

export function ResetPasswordForm() {
  const { auth, fields } = getMessages();
  const enter = useEnter();
  const { register, handleSubmit, setError, formState } = useForm({
    resolver: zodResolver(resetPasswordSchema),
  });
  const { errors, isSubmitting, isSubmitSuccessful } = formState;

  const onSubmit = handleSubmit(async ({ password }) => {
    const { error } = await createClient().auth.updateUser({ password });
    if (error) setError("root", { message: authErrorMessage(error) });
    else enter();
  });

  return (
    <form method="post" noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
      {errors.root && <Alert variant="error">{errors.root.message}</Alert>}
      <FormField
        label={fields.newPassword}
        hint={fields.passwordHint}
        error={errors.password?.message}
      >
        {(control) => (
          <Input
            type="password"
            autoComplete="new-password"
            {...control}
            {...register("password")}
          />
        )}
      </FormField>
      <SubmitButton pending={isSubmitting || isSubmitSuccessful}>{auth.reset.submit}</SubmitButton>
    </form>
  );
}
