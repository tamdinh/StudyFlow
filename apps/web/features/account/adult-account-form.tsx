"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { FormField } from "@/components/form-field";
import { SubmitButton } from "@/components/submit-button";
import { Alert } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { adultAccountSchema, type AdultAccountInput } from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";
import { updateAdultAccountAction } from "./actions";

export function AdultAccountForm({ defaultValues }: { defaultValues: AdultAccountInput }) {
  const { fields, form } = getMessages();
  const [saved, setSaved] = useState(false);
  const { register, handleSubmit, setError, formState } = useForm({
    resolver: zodResolver(adultAccountSchema),
    defaultValues,
  });
  const { errors, isSubmitting } = formState;

  const onSubmit = handleSubmit(async (input) => {
    setSaved(false);
    const result = await updateAdultAccountAction(input).catch(
      () => ({ ok: false, error: form.failed }) as const,
    );
    if (result.ok) setSaved(true);
    else setError("root", { message: result.error });
  });

  return (
    <form method="post" noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
      {errors.root && <Alert variant="error">{errors.root.message}</Alert>}
      {saved && <Alert>{form.saved}</Alert>}
      <FormField label={fields.displayName} error={errors.displayName?.message}>
        {(control) => <Input autoComplete="name" {...control} {...register("displayName")} />}
      </FormField>
      <SubmitButton pending={isSubmitting}>{form.save}</SubmitButton>
    </form>
  );
}
