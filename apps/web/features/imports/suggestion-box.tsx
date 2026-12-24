"use client";

import { Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore, useTransition } from "react";
import { FormField } from "@/components/form-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { getMessages } from "@/lib/i18n";
import type { Suggestions } from "@/services/imports/suggestions";
import { requestSuggestionsAction } from "./actions";

const REFRESH_MS = 3000;
const LONG_WAIT_MS = 2 * 60 * 1000;

const everySecond = (listener: () => void) => {
  const timer = setInterval(listener, 1000);
  return () => clearInterval(timer);
};

type SuggestionBoxProps = {
  importId: string;
  run: Suggestions["run"];
  /** Questions without an answer that the model could be asked about, and how many it has one for. */
  wanted: number;
  found: number;
  subjects: { id: string; name: string }[];
  /** The one to start with. */
  subjectId: string;
};

/** Asks a language model for the answers that are missing, and says what came of it. */
export function SuggestionBox({ importId, run, wanted, found, ...props }: SuggestionBoxProps) {
  const { form, imports } = getMessages();
  const text = imports.sheet.ai;
  const router = useRouter();
  const [subjectId, setSubjectId] = useState(props.subjectId);
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const isAsking = run?.status === "queued" || run?.status === "processing";
  const isLong = useSyncExternalStore(
    everySecond,
    () => run?.status === "queued" && Date.now() - run.createdAt.getTime() > LONG_WAIT_MS,
    () => false,
  );

  useEffect(() => {
    if (!isAsking) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [isAsking, router]);

  // Asking again, such as after choosing another model, is possible but not what is next.
  const hasAll = found === wanted;

  // Nothing to ask, and nothing that was asked to report on.
  if (wanted === 0 && !isAsking) return null;

  const ask = () =>
    startTransition(async () => {
      setError(undefined);
      const result = await requestSuggestionsAction(importId, subjectId).catch(
        () => ({ ok: false, error: form.requestFailed }) as const,
      );
      if (!result.ok) setError(result.error);
    });

  const failures: Partial<Record<string, string>> = { ...imports.failures, ...text.failures };
  return (
    <section
      aria-labelledby="ai-answers"
      className="flex flex-col gap-3 rounded-lg border bg-card p-4"
    >
      <h2 id="ai-answers" className="text-lg font-bold">
        {text.title}
      </h2>
      <p className="text-sm text-muted-foreground">{text.intro}</p>
      {error && <Alert variant="error">{error}</Alert>}
      {isAsking && <Alert>{isLong ? text.askingLong : text.asking}</Alert>}
      {run?.status === "failed" && (
        <Alert variant="error">
          {failures[run.errorCode ?? ""] ?? imports.failures.unavailable}
        </Alert>
      )}
      {run?.status === "ready" && <Alert>{text.done(found, wanted)}</Alert>}
      {wanted > 0 && (
        <div className="max-w-xs">
          <FormField label={text.subject} hint={text.subjectHint}>
            {(control) => (
              <NativeSelect
                {...control}
                value={subjectId}
                disabled={isAsking}
                onChange={(event) => setSubjectId(event.target.value)}
              >
                {props.subjects.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </NativeSelect>
            )}
          </FormField>
        </div>
      )}
      {wanted > 0 && (
        <Button
          variant={hasAll ? "outline" : "default"}
          className="self-start"
          disabled={pending || isAsking}
          onClick={ask}
        >
          <Sparkles aria-hidden className="size-5" />
          {hasAll ? text.askAgain(wanted) : text.ask(wanted)}
        </Button>
      )}
    </section>
  );
}
