"use client";

import { useState, useTransition } from "react";

/**
 * A transition shared by several buttons, which remembers who started it: all of them wait, and only
 * the pressed one shows that it is working.
 */
export function usePendingAction<Name extends string = string>() {
  const [pending, startTransition] = useTransition();
  const [running, setRunning] = useState<Name>();
  return {
    pending,
    isRunning: (name: Name) => pending && running === name,
    start: (name: Name, action: () => Promise<void>) => {
      setRunning(name);
      startTransition(action);
    },
  };
}
