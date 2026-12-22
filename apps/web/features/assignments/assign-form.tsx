"use client";

import { useState, useTransition } from "react";
import { FormField } from "@/components/form-field";
import { SubmitButton } from "@/components/submit-button";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fromLocalInput } from "@/lib/dates";
import { assignmentInputSchema } from "@/lib/exam-schemas";
import { getMessages } from "@/lib/i18n";
import { assignExamAction } from "./actions";

type AssignFormProps = {
  examId: string;
  students: { id: string; displayName: string }[];
  groups: { id: string; name: string; studentIds: string[] }[];
};

/** Gives an exam to the chosen students, with one deadline. */
export function AssignForm({ examId, students, groups }: AssignFormProps) {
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
        {groups.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {groups.map(({ id, name, studentIds }) => (
              <Button
                key={id}
                size="sm"
                variant="outline"
                onClick={() => setChosen((current) => [...new Set([...current, ...studentIds])])}
              >
                {text.group(name)}
              </Button>
            ))}
          </div>
        )}
        <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
          {students.map(({ id, displayName }) => (
            <label key={id} className="flex items-start gap-3 py-1">
              <input
                type="checkbox"
                className="mt-1 size-4 accent-primary"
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
      <div className="grid items-start gap-4 sm:grid-cols-2">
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
      <SubmitButton pending={pending || chosen.length === 0}>{text.assign}</SubmitButton>
    </form>
  );
}
