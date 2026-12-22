"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { getMessages } from "@/lib/i18n";
import { deleteStudentAction } from "./actions";

export function DeleteStudent({ studentId, name }: { studentId: string; name: string }) {
  const { form, students } = getMessages();
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  const confirm = () =>
    startTransition(async () => {
      const result = await deleteStudentAction(studentId).catch(
        () => ({ ok: false, error: form.failed }) as const,
      );
      if (result.ok) router.push("/dashboard");
      else setError(result.error);
    });

  return (
    <>
      <Button
        variant="destructive"
        className="self-start"
        onClick={() => {
          setError(undefined);
          dialog.current?.showModal();
        }}
      >
        {students.delete}
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="m-auto w-[min(28rem,calc(100%-2rem))] rounded-lg border bg-popover p-6 text-popover-foreground backdrop:bg-black/40"
      >
        <div className="flex flex-col gap-4">
          <h2 id={titleId} className="text-lg font-semibold">
            {students.deleteTitle(name)}
          </h2>
          <p className="text-muted-foreground">{students.deleteHint}</p>
          {error && <Alert variant="error">{error}</Alert>}
          <div className="flex flex-wrap justify-end gap-3">
            <Button variant="outline" onClick={() => dialog.current?.close()} disabled={pending}>
              {form.cancel}
            </Button>
            <Button variant="destructive" onClick={confirm} disabled={pending}>
              {students.delete}
            </Button>
          </div>
        </div>
      </dialog>
    </>
  );
}
