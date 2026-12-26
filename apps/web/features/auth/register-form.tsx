"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { FormField } from "@/components/form-field";
import { SubmitButton } from "@/components/submit-button";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getMessages } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";
import { callbackUrl } from "./callback-url";
import { authErrorMessage } from "./errors";
import { ResendConfirmation } from "./resend-confirmation";
import { registerSchema } from "./schemas";
import { ShowPassword } from "./show-password";
import { useEnter } from "./use-enter";

const roleOptions = ["parent", "student"] as const;

export function RegisterForm() {
  const { auth, fields, roles } = getMessages();
  const enter = useEnter();
  const router = useRouter();
  const [sentTo, setSentTo] = useState<string>();
  const [showPassword, setShowPassword] = useState(false);
  const { register, handleSubmit, setError, formState } = useForm({
    resolver: zodResolver(registerSchema),
  });
  const { errors, isSubmitting, isSubmitSuccessful } = formState;

  const onSubmit = handleSubmit(async ({ email, password, displayName, accountRole }) => {
    const { data, error } = await createClient().auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: callbackUrl("confirm"),
        // Read by the database when it creates the profile.
        data: { display_name: displayName, account_role: accountRole },
      },
    });
    if (error) {
      setError("root", { message: authErrorMessage(error) });
      // The administrator may have closed registration meanwhile: the page then says so.
      router.refresh();
    }
    // There is a session at once only if the Supabase project does not confirm email addresses.
    else if (data.session) enter();
    else setSentTo(email);
  });

  if (sentTo) {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="text-xl font-bold">{auth.checkEmail.title}</h2>
        <p>{auth.checkEmail.confirm(sentTo)}</p>
        <p className="text-sm text-muted-foreground">{auth.checkEmail.confirmExisting}</p>
        <ResendConfirmation email={sentTo} />
        <Link href="/login" className={buttonVariants()}>
          {auth.checkEmail.backToLogin}
        </Link>
      </div>
    );
  }

  return (
    <form method="post" noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
      {errors.root && <Alert variant="error">{errors.root.message}</Alert>}
      <fieldset className="flex flex-col gap-2" aria-describedby="role-message">
        <legend className="mb-1.5 font-semibold">{auth.register.roleLegend}</legend>
        {roleOptions.map((role) => (
          <label
            key={role}
            className="flex cursor-pointer items-center gap-3 rounded-md border-[1.5px] px-4 py-2.5 has-checked:border-primary has-checked:bg-accent has-focus-visible:ring-3 has-focus-visible:ring-ring"
          >
            <input
              type="radio"
              value={role}
              className="size-4 accent-primary outline-none"
              {...register("accountRole")}
            />
            <span className="flex flex-col">
              <span className="font-bold">{roles[role]}</span>
              <span className="text-sm text-muted-foreground">{roles[`${role}Hint`]}</span>
            </span>
          </label>
        ))}
        <p
          id="role-message"
          className={
            errors.accountRole ? "text-sm text-destructive" : "text-sm text-muted-foreground"
          }
        >
          {errors.accountRole?.message ?? auth.register.childHint}
        </p>
      </fieldset>
      <FormField label={fields.displayName} error={errors.displayName?.message}>
        {(control) => <Input autoComplete="name" {...control} {...register("displayName")} />}
      </FormField>
      <FormField label={fields.email} error={errors.email?.message}>
        {(control) => (
          <Input type="email" autoComplete="email" {...control} {...register("email")} />
        )}
      </FormField>
      <FormField
        label={fields.password}
        hint={fields.passwordHint}
        error={errors.password?.message}
      >
        {(control) => (
          <Input
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            {...control}
            {...register("password")}
          />
        )}
      </FormField>
      <ShowPassword checked={showPassword} onChange={setShowPassword} />
      <SubmitButton pending={isSubmitting || isSubmitSuccessful}>
        {auth.register.submit}
      </SubmitButton>
    </form>
  );
}
