"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { FormField } from "@/components/form-field";
import { SubmitButton } from "@/components/submit-button";
import { Alert } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { groupSchema, type ActionResult } from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";

type NameFormProps = {
  label: string;
  submitLabel: string;
  defaultName?: string;
  /** A Server Action. */
  save: (name: string) => Promise<ActionResult>;
  onSaved?: () => void;
};

/** One name and a button: adds or renames a part of the curriculum. */
export function NameForm({ label, submitLabel, defaultName = "", save, onSaved }: NameFormProps) {
  const { form } = getMessages();
  const { register, handleSubmit, setError, reset, formState } = useForm({
    resolver: zodResolver(groupSchema),
    defaultValues: { name: defaultName },
  });
  const { errors, isSubmitting } = formState;

  const onSubmit = handleSubmit(async ({ name }) => {
    const result = await save(name).catch(() => ({ ok: false, error: form.failed }) as const);
    if (!result.ok) setError("root", { message: result.error });
    else {
      reset();
      onSaved?.();
    }
  });

  return (
    <form method="post" noValidate onSubmit={onSubmit} className="flex flex-col gap-3">
      {errors.root && <Alert variant="error">{errors.root.message}</Alert>}
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-48 flex-1">
          <FormField label={label} error={errors.name?.message}>
            {(control) => <Input autoComplete="off" {...control} {...register("name")} />}
          </FormField>
        </div>
        <SubmitButton pending={isSubmitting}>{submitLabel}</SubmitButton>
      </div>
    </form>
  );
}
