"use client";

import { useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";

const subscribe = () => () => {};

/**
 * Stays disabled until React has taken over the page. Before that, the browser itself would submit
 * the form, without validation and with nothing to receive it.
 */
export function SubmitButton({ pending, children }: { pending: boolean; children: string }) {
  const hydrated = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  return (
    <Button type="submit" disabled={!hydrated || pending} aria-busy={pending}>
      {children}
    </Button>
  );
}
