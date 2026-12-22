"use client";

import { parseDecimal } from "@studyflow/question-schema";
import { useState, useTransition } from "react";
import { FormField } from "@/components/form-field";
import { SubmitButton } from "@/components/submit-button";
import { Alert } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { gradeInputSchema } from "@/lib/exam-schemas";
import { getMessages } from "@/lib/i18n";
import { gradeAction } from "./actions";

type GradeFormProps = {
  recordId: string;
  score: number | null;
  maxScore: number;
  comment: string | null;
};

/** Open for an answer that waits for a person, folded away for one that has a score. */
export function GradeForm({ recordId, score, maxScore, comment }: GradeFormProps) {
  const { form, results: text } = getMessages();
  const [scoreText, setScoreText] = useState(score === null ? "" : String(score).replace(".", ","));
  const [commentText, setCommentText] = useState(comment ?? "");
  const [scoreError, setScoreError] = useState<string>();
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  const save = () =>
    startTransition(async () => {
      const input = { score: parseDecimal(scoreText) ?? -1, comment: commentText };
      const isValid = gradeInputSchema.safeParse(input).success && input.score <= maxScore;
      setScoreError(isValid ? undefined : text.gradeInvalid);
      if (!isValid) return;
      const result = await gradeAction(recordId, input).catch(
        () => ({ ok: false, error: form.failed }) as const,
      );
      setError(result.ok ? undefined : result.error);
    });

  return (
    <details open={score === null} className="rounded-md border px-4 py-3">
      <summary className="cursor-pointer text-sm font-medium">
        {score === null ? text.grade : text.regrade}
      </summary>
      <form
        method="post"
        noValidate
        className="mt-3 flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        {error && <Alert variant="error">{error}</Alert>}
        <FormField label={text.gradeField(maxScore)} error={scoreError}>
          {(control) => (
            <Input
              {...control}
              inputMode="decimal"
              autoComplete="off"
              className="max-w-40"
              value={scoreText}
              onChange={(event) => setScoreText(event.target.value)}
            />
          )}
        </FormField>
        <FormField label={text.comment}>
          {(control) => (
            <Textarea
              {...control}
              rows={3}
              maxLength={2000}
              value={commentText}
              onChange={(event) => setCommentText(event.target.value)}
            />
          )}
        </FormField>
        <SubmitButton pending={pending}>{text.saveGrade}</SubmitButton>
      </form>
    </details>
  );
}
