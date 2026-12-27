"use client";

import { useState, useTransition } from "react";
import { FormField } from "@/components/form-field";
import { SubmitButton } from "@/components/submit-button";
import { Alert } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { fromLocalInput } from "@/lib/dates";
import { assignmentInputSchema } from "@/lib/exam-schemas";
import { getMessages } from "@/lib/i18n";
import { assignExamAction } from "./actions";

type AssignFormProps = {
  examId: string;
  students: { id: string; displayName: string }[];
};

/** Gives an exam to the chosen students, with one deadline. */
export function AssignForm({ examId, students }: AssignFormProps) {
  const { assignments: text, exams, form } = getMessages();
  const [chosen, setChosen] = useState<string[]>([]);
  const [dueAt, setDueAt] = useState("");
  const [maxAttempts, setMaxAttempts] = useState("");
  const [result, setResult] = useState<{ ok: boolean; message: string }>();
  const [limitError, setLimitError] = useState<string>();
  const [pending, startTransition] = useTransition();

  const assign = () =>
    startTransition(async () => {
      setResult(undefined);
      const input = {
        studentIds: chosen,
        dueAt: fromLocalInput(dueAt),
        maxAttempts: maxAttempts.trim() === "" ? null : Number(maxAttempts),
      };
      const isValid = assignmentInputSchema.safeParse(input).success;
      setLimitError(isValid ? undefined : exams.errors.maxAttempts);
      if (!isValid) return;
      const answer = await assignExamAction(examId, input).catch(
        () => ({ ok: false, error: form.failed }) as const,
      );
      setResult({ ok: answer.ok, message: answer.ok ? text.assigned : answer.error });
      if (answer.ok) setChosen([]);
    });

  return (
    <form
      method="post"
      noValidate
      className="flex flex-col gap-4 rounded-lg border bg-card p-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (chosen.length > 0) assign();
      }}
    >
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-medium">{text.students}</legend>
        <div className="flex flex-wrap gap-2">
          {students.map(({ id, displayName }) => (
            <label
              key={id}
              className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-md border-[1.5px] px-3.5 py-1 has-checked:border-primary has-checked:bg-accent pointer-fine:min-h-9"
            >
              <input
                type="checkbox"
                className="size-4"
                checked={chosen.includes(id)}
                onChange={(event) =>
                  setChosen((current) =>
                    event.target.checked
                      ? [...current, id]
                      : current.filter((student) => student !== id),
                  )
                }
              />
              <span className="wrap-anywhere">{displayName}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-[repeat(2,minmax(0,18rem))]">
        <FormField label={text.dueAt} hint={text.dueHint}>
          {(control) => (
            <Input
              {...control}
              type="datetime-local"
              value={dueAt}
              onChange={(event) => setDueAt(event.target.value)}
            />
          )}
        </FormField>
        <FormField label={exams.fields.maxAttempts} hint={text.maxAttemptsHint} error={limitError}>
          {(control) => (
            <Input
              {...control}
              inputMode="numeric"
              autoComplete="off"
              value={maxAttempts}
              onChange={(event) => setMaxAttempts(event.target.value)}
            />
          )}
        </FormField>
      </div>
      <p className="text-sm text-muted-foreground">{text.againHint}</p>
      {result && <Alert variant={result.ok ? "info" : "error"}>{result.message}</Alert>}
      <div className="flex flex-col sm:flex-row">
        <SubmitButton pending={pending} disabled={chosen.length === 0}>
          {text.assign}
        </SubmitButton>
      </div>
    </form>
  );
}
