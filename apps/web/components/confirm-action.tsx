"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type ConfirmActionProps = {
  /** On the button that opens the dialog, and on the one that confirms. */
  label: string;
  title: string;
  hint: string;
  action: () => Promise<ActionResult>;
  size?: "default" | "sm";
  /** The dialog's own words, where `label` and "Cancel" would not say what happens. */
  confirmLabel?: string;
  cancelLabel?: string;
  /** How the button that opens the dialog looks. Also an icon alone, with `label` as its name. */
  trigger?: { variant?: "default" | "outline" | "ghost"; icon?: ReactNode };
  /** The dark box the exam uses to ask a child. */
  tone?: "plain" | "dark";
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
  confirmLabel,
  cancelLabel,
  trigger,
  tone = "plain",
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
  const closeWhenDone = useRef(false);
  const isDark = tone === "dark";

  const confirm = () =>
    startTransition(async () => {
      const result = await action().catch(() => ({ ok: false, error: form.failed }) as const);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      closeWhenDone.current = true;
      if (returnTo) router.push(returnTo);
      router.refresh();
    });

  // The dialog stays, busy, until the page behind it is up to date or the next one is there.
  useEffect(() => {
    if (pending || !closeWhenDone.current) return;
    closeWhenDone.current = false;
    dialog.current?.close();
  }, [pending]);

  return (
    <>
      <Button
        variant={
          trigger?.variant ??
          (trigger?.icon
            ? "ghost"
            : size === "sm"
              ? "outline"
              : variant === "destructive"
                ? "danger"
                : variant)
        }
        size={trigger?.icon ? "icon" : size}
        className="self-start"
        aria-label={trigger?.icon ? label : undefined}
        onClick={() => {
          setError(undefined);
          dialog.current?.showModal();
        }}
      >
        {trigger?.icon ?? label}
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className={cn(
          "m-auto w-[min(28rem,calc(100%-2rem))] rounded-xl border p-6 text-left backdrop:bg-foreground/60",
          isDark
            ? "border-foreground bg-foreground text-card"
            : "bg-popover text-popover-foreground",
        )}
      >
        <div className="flex flex-col gap-4">
          <h2 id={titleId} className="text-xl font-bold wrap-anywhere">
            {title}
          </h2>
          <p className={isDark ? "text-secondary" : "text-muted-foreground"}>{hint}</p>
          {error && <Alert variant="error">{error}</Alert>}
          {children}
          <div className="flex flex-wrap justify-end gap-3">
            <Button
              variant="outline"
              className={cn(isDark && "border-card bg-transparent text-card hover:bg-card/10")}
              onClick={() => dialog.current?.close()}
              disabled={pending}
            >
              {cancelLabel ?? form.cancel}
            </Button>
            <Button
              variant={isDark ? "outline" : variant}
              className={cn(isDark && "border-card font-bold text-foreground")}
              onClick={confirm}
              pending={pending}
            >
              {confirmLabel ?? label}
            </Button>
          </div>
        </div>
      </dialog>
    </>
  );
}
