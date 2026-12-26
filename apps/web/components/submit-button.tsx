"use client";

import { useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";

const subscribe = () => () => {};

/**
 * Stays disabled until React has taken over the page. Before that, the browser itself would submit
 * the form, without validation and with nothing to receive it.
 */
type SubmitButtonProps = { pending: boolean; disabled?: boolean; children: string };

export function SubmitButton({ pending, disabled = false, children }: SubmitButtonProps) {
  const hydrated = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  return (
    <Button type="submit" disabled={!hydrated || disabled} pending={pending}>
      {children}
    </Button>
  );
}
