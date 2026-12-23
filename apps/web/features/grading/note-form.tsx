"use client";

import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { MAX_NOTE_LENGTH } from "@/lib/exam-schemas";
import { getMessages } from "@/lib/i18n";
import { noteAction } from "./actions";

/** A parent's words to the child, written in red as a teacher would. */
export function NoteForm({ attemptId, note }: { attemptId: string; note: string }) {
  const { form, results: text } = getMessages();
  const [value, setValue] = useState(note);
  const [result, setResult] = useState<{ ok: boolean; message: string }>();
  const [pending, startTransition] = useTransition();
  const save = () =>
    startTransition(async () => {
      const answer = await noteAction(attemptId, value).catch(
        () => ({ ok: false, error: form.failed }) as const,
      );
      setResult({ ok: answer.ok, message: answer.ok ? text.noteSaved : answer.error });
    });
  return (
    <form
      method="post"
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <textarea
        aria-label={text.noteLabel}
        rows={2}
        maxLength={MAX_NOTE_LENGTH}
        placeholder={text.notePlaceholder}
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
          setResult(undefined);
        }}
        className="w-full resize-y rounded-md border-[1.5px] border-dashed border-input bg-card px-3 py-2 font-hand text-2xl leading-snug text-pen"
      />
      <Button type="submit" variant="outline" size="sm" className="self-start" disabled={pending}>
        {text.saveNote}
      </Button>
      {result && <Alert variant={result.ok ? "info" : "error"}>{result.message}</Alert>}
    </form>
  );
}
