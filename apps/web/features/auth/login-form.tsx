"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "@/components/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { FormField } from "@/components/form-field";
import { SubmitButton } from "@/components/submit-button";
import { Alert } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { getMessages } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";
import { authErrorMessage } from "./errors";
import { ResendConfirmation } from "./resend-confirmation";
import { loginSchema } from "./schemas";
import { ShowPassword } from "./show-password";
import { useEnter } from "./use-enter";

/**
 * The auth forms call Supabase from the browser, not through our server: Supabase limits attempts
 * per IP address, and behind our server everyone would share one.
 */
export function LoginForm({ next }: { next: string }) {
  const { auth, fields } = getMessages();
  const enter = useEnter(next);
  const [unconfirmedEmail, setUnconfirmedEmail] = useState<string>();
  const [showPassword, setShowPassword] = useState(false);
  const { register, handleSubmit, setError, formState } = useForm({
    resolver: zodResolver(loginSchema),
  });
  const { errors, isSubmitting, isSubmitSuccessful } = formState;

  const onSubmit = handleSubmit(async (credentials) => {
    setUnconfirmedEmail(undefined);
    const { error } = await createClient().auth.signInWithPassword(credentials);
    if (error) {
      if (error.code === "email_not_confirmed") setUnconfirmedEmail(credentials.email);
      setError("root", { message: authErrorMessage(error) });
      return;
    }
    enter();
  });

  return (
    <form method="post" noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
      {errors.root && <Alert variant="error">{errors.root.message}</Alert>}
      {unconfirmedEmail && <ResendConfirmation email={unconfirmedEmail} />}
      <FormField label={fields.email} error={errors.email?.message}>
        {(control) => (
          <Input type="email" autoComplete="email" {...control} {...register("email")} />
        )}
      </FormField>
      <FormField label={fields.password} error={errors.password?.message}>
        {(control) => (
          <Input
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            {...control}
            {...register("password")}
          />
        )}
      </FormField>
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <ShowPassword checked={showPassword} onChange={setShowPassword} />
        <Link
          href="/forgot-password"
          className="flex min-h-11 items-center text-primary underline underline-offset-4"
        >
          {auth.login.forgot}
        </Link>
      </div>
      <SubmitButton pending={isSubmitting || isSubmitSuccessful}>{auth.login.submit}</SubmitButton>
    </form>
  );
}
