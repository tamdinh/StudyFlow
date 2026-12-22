"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition, type ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";

type ConfirmActionProps = {
  /** On the button that opens the dialog, and on the one that confirms. */
  label: string;
  title: string;
  hint: string;
  action: () => Promise<ActionResult>;
  size?: "default" | "sm";
  /** `default` for something that is final but not a loss. */
  variant?: "default" | "destructive";
  /** Where to go afterwards. Without it, the page stays and is refreshed. */
  returnTo?: string;
  /** Extra fields, such as a password. */
  children?: ReactNode;
};

/** A button for something that cannot be undone, which asks first. */
export function ConfirmAction({
  label,
  title,
  hint,
  action,
  size,
  variant = "destructive",
  returnTo,
  children,
}: ConfirmActionProps) {
  const { form } = getMessages();
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  const confirm = () =>
    startTransition(async () => {
      const result = await action().catch(() => ({ ok: false, error: form.failed }) as const);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      dialog.current?.close();
      if (returnTo) router.push(returnTo);
      router.refresh();
    });

  return (
    <>
      <Button
        variant={size === "sm" ? "outline" : variant}
        size={size}
        className="self-start"
        onClick={() => {
          setError(undefined);
          dialog.current?.showModal();
        }}
      >
        {label}
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="m-auto w-[min(28rem,calc(100%-2rem))] rounded-lg border bg-popover p-6 text-left text-popover-foreground backdrop:bg-black/40"
      >
        <div className="flex flex-col gap-4">
          <h2 id={titleId} className="text-lg font-semibold wrap-anywhere">
            {title}
          </h2>
          <p className="text-muted-foreground">{hint}</p>
          {error && <Alert variant="error">{error}</Alert>}
          {children}
          <div className="flex flex-wrap justify-end gap-3">
            <Button variant="outline" onClick={() => dialog.current?.close()} disabled={pending}>
              {form.cancel}
            </Button>
            <Button variant={variant} onClick={confirm} disabled={pending}>
              {label}
            </Button>
          </div>
        </div>
      </dialog>
    </>
  );
}
