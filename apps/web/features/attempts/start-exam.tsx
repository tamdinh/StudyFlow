"use client";

import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { getMessages } from "@/lib/i18n";
import { startAttemptAction } from "./actions";

type StartExamProps = { studentId: string; assignmentId: string; label: string };

export function StartExam({ studentId, assignmentId, label }: StartExamProps) {
  const { form } = getMessages();
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const start = () =>
    startTransition(async () => {
      try {
        // A successful start goes to the attempt instead of answering.
        const result = await startAttemptAction(studentId, assignmentId);
        if (result && !result.ok) setError(result.error);
      } catch (failure) {
        // Next.js redirects by throwing, and has to receive it.
        if (typeof failure === "object" && failure !== null && "digest" in failure) throw failure;
        setError(form.requestFailed);
      }
    });
  return (
    <div className="flex flex-col gap-3">
      {error && <Alert variant="error">{error}</Alert>}
      <Button
        size="lg"
        className="self-start max-sm:self-stretch"
        disabled={pending}
        onClick={start}
      >
        {label}
      </Button>
    </div>
  );
}
