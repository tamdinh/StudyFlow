"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { FormField } from "@/components/form-field";
import { SubmitButton } from "@/components/submit-button";
import { Alert } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { groupSchema } from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";
import { createGroupAction } from "./actions";

export function GroupForm() {
  const { form, teaching } = getMessages();
  const { register, handleSubmit, setError, reset, formState } = useForm({
    resolver: zodResolver(groupSchema),
  });
  const { errors, isSubmitting } = formState;

  const onSubmit = handleSubmit(async (group) => {
    const result = await createGroupAction(group).catch(
      () => ({ ok: false, error: form.failed }) as const,
    );
    if (result.ok) reset({ name: "" });
    else setError("root", { message: result.error });
  });

  return (
    <form method="post" noValidate onSubmit={onSubmit} className="flex max-w-md flex-col gap-3">
      {errors.root && <Alert variant="error">{errors.root.message}</Alert>}
      <FormField label={teaching.groupName} error={errors.name?.message}>
        {(control) => <Input autoComplete="off" {...control} {...register("name")} />}
      </FormField>
      <SubmitButton pending={isSubmitting}>{teaching.createGroup}</SubmitButton>
    </form>
  );
}
