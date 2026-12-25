"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { FormField } from "@/components/form-field";
import { SubmitButton } from "@/components/submit-button";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import {
  gradeLevels,
  studentSchema,
  type ActionResult,
  type StudentInput,
} from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";

type StudentFormProps = {
  /** A Server Action. */
  save: (student: StudentInput) => Promise<ActionResult>;
  submitLabel: string;
  nameLabel: string;
  defaultValues?: StudentInput;
  /** Where to go after saving. Without it, the form stays and says that it saved. */
  returnTo?: string;
};

export function StudentForm({
  save,
  submitLabel,
  nameLabel,
  defaultValues,
  returnTo,
}: StudentFormProps) {
  const { fields, form, students } = getMessages();
  const router = useRouter();
  const [saved, setSaved] = useState(false);
  const [leaving, startLeaving] = useTransition();
  const { register, handleSubmit, setError, formState } = useForm({
    resolver: zodResolver(studentSchema),
    defaultValues,
  });
  const { errors, isSubmitting } = formState;

  const onSubmit = handleSubmit(async (student) => {
    setSaved(false);
    const result = await save(student).catch(() => ({ ok: false, error: form.failed }) as const);
    if (!result.ok) setError("root", { message: result.error });
    else if (returnTo) startLeaving(() => router.push(returnTo));
    else setSaved(true);
  });

  return (
    <form method="post" noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
      {errors.root && <Alert variant="error">{errors.root.message}</Alert>}
      {saved && <Alert>{form.saved}</Alert>}
      <FormField label={nameLabel} error={errors.displayName?.message}>
        {(control) => <Input autoComplete="off" {...control} {...register("displayName")} />}
      </FormField>
      <FormField label={fields.gradeLevel} error={errors.gradeLevel?.message}>
        {(control) => (
          <NativeSelect
            {...control}
            {...register("gradeLevel", {
              setValueAs: (value: string | number | null) => (value ? Number(value) : null),
            })}
          >
            <option value="">{fields.noGrade}</option>
            {gradeLevels.map((level) => (
              <option key={level} value={level}>
                {students.grade(level)}
              </option>
            ))}
          </NativeSelect>
        )}
      </FormField>
      <div className="flex flex-wrap gap-3">
        <SubmitButton pending={isSubmitting || leaving}>{submitLabel}</SubmitButton>
        {returnTo && (
          <Link href={returnTo} className={buttonVariants({ variant: "outline" })}>
            {form.cancel}
          </Link>
        )}
      </div>
    </form>
  );
}
