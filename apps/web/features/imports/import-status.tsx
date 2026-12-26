"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { getMessages } from "@/lib/i18n";
import { retryImportAction } from "./actions";

const REFRESH_MS = 3000;

/** Asks for the page again until the worker is done. */
export function WaitForImport({ isLong }: { isLong: boolean }) {
  const text = getMessages().imports;
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [router]);
  return (
    <Alert>
      <Spinner className="mr-2 inline align-text-bottom" />
      {isLong ? text.waitingLong : text.waiting}
    </Alert>
  );
}

type FailedImportProps = { importId: string; errorCode: string | null; canRetry: boolean };

export function FailedImport({ importId, errorCode, canRetry }: FailedImportProps) {
  const { form, imports: text } = getMessages();
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const failures: Partial<Record<string, string>> = text.failures;
  const retry = () =>
    startTransition(async () => {
      const result = await retryImportAction(importId).catch(
        () => ({ ok: false, error: form.requestFailed }) as const,
      );
      setError(result.ok ? undefined : result.error);
    });
  return (
    <div className="flex flex-col items-start gap-3">
      <Alert variant="error" className="w-full">
        {failures[errorCode ?? ""] ?? text.failures.unavailable}
      </Alert>
      {error && <Alert variant="error">{error}</Alert>}
      {canRetry && (
        <Button variant="outline" pending={pending} onClick={retry}>
          {text.retry}
        </Button>
      )}
    </div>
  );
}
