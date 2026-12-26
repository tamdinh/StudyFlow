"use client";

import { Camera as CameraIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore, useTransition } from "react";
import { FormField } from "@/components/form-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { getMessages } from "@/lib/i18n";
import {
  answerFilePath,
  FILE_NAME_HEADER,
  MAX_DOCUMENT_BYTES,
  MAX_PAGES,
  uploadResponseSchema,
} from "@/lib/import-schemas";
import type { AnswerFile } from "@/services/imports/answers";
import { asOneDocument, inOrder } from "./as-one-document";
import { Camera } from "./camera";

const REFRESH_MS = 3000;
const LONG_WAIT_MS = 2 * 60 * 1000;

const everySecond = (listener: () => void) => {
  const timer = setInterval(listener, 1000);
  return () => clearInterval(timer);
};

type AnswerFileBoxProps = {
  importId: string;
  file: AnswerFile | null;
  /** How many of the file's answers belong to a question, and the numbers of those that do not. */
  matched: number;
  unmatched: string[];
};

/** Adds a file that states the answers, and says what came of reading the newest one. */
export function AnswerFileBox({ importId, file, matched, unmatched }: AnswerFileBoxProps) {
  const { form, imports: text, questions } = getMessages();
  const router = useRouter();
  const [isAiming, setAiming] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const isReading = file?.status === "queued" || file?.status === "processing";
  const isLong = useSyncExternalStore(
    everySecond,
    () => file?.status === "queued" && Date.now() - file.createdAt.getTime() > LONG_WAIT_MS,
    () => false,
  );

  useEffect(() => {
    if (!isReading) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [isReading, router]);

  const upload = (chosen: File[]) => {
    if (chosen.length === 0) return;
    startTransition(async () => {
      setError(undefined);
      const answers = await asOneDocument(chosen, text);
      if (typeof answers === "string") return setError(answers);
      if (answers.document.size > MAX_DOCUMENT_BYTES) return setError(text.uploadErrors.size);
      const response = await fetch(answerFilePath(importId), {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          [FILE_NAME_HEADER]: encodeURIComponent(answers.fileName),
        },
        body: answers.document,
      }).catch(() => null);
      if (!response) return setError(form.requestFailed);
      // The server's own errors are not JSON. They are not a problem with the user's network.
      const body: unknown = await response.json().catch(() => null);
      if (response.status >= 500 && body === null) return setError(form.serverError);
      const answer = uploadResponseSchema.safeParse(body);
      if (!answer.success) setError(questions.invalid);
      else if ("error" in answer.data) setError(text.uploadErrors[answer.data.error]);
      else router.refresh();
    });
  };

  const failures: Partial<Record<string, string>> = text.failures;
  return (
    <section
      aria-labelledby="answer-file"
      className="flex flex-col gap-3 rounded-lg border bg-card p-4"
    >
      <h2 id="answer-file" className="text-lg font-bold">
        {text.sheet.upload}
      </h2>
      <FormField label={text.sheet.file} hint={text.sheet.uploadHint}>
        {(control) => (
          <Input
            {...control}
            type="file"
            multiple
            accept=".pdf,.docx,image/*,.heic,.heif"
            className="h-auto py-2"
            disabled={pending || isReading}
            onChange={(event) => {
              const chosen = [...(event.target.files ?? [])].sort(inOrder);
              // So that choosing the same file again is noticed.
              event.target.value = "";
              upload(chosen);
            }}
          />
        )}
      </FormField>
      <Button
        variant="outline"
        className="sm:hidden"
        pending={pending || isReading}
        onClick={() => setAiming(true)}
      >
        <CameraIcon aria-hidden className="size-5" />
        {text.sheet.takePhoto}
      </Button>
      {isAiming && (
        <Camera
          before={0}
          room={MAX_PAGES}
          onDone={(chosen) => {
            setAiming(false);
            upload(chosen);
          }}
          onCancel={() => setAiming(false)}
        />
      )}
      {pending && (
        <Alert>
          <Spinner className="mr-2 inline align-text-bottom" />
          {text.sheet.uploading}
        </Alert>
      )}
      {error && <Alert variant="error">{error}</Alert>}
      {isReading && (
        <Alert>
          <Spinner className="mr-2 inline align-text-bottom" />
          {isLong ? text.sheet.readingLong : text.sheet.reading(file.fileName)}
        </Alert>
      )}
      {file?.status === "failed" && (
        <Alert variant="error">{failures[file.errorCode ?? ""] ?? text.failures.unavailable}</Alert>
      )}
      {file?.status === "ready" && (
        <>
          <Alert>{text.sheet.read(file.fileName, file.answers.length, matched)}</Alert>
          {unmatched.length > 0 && (
            <Alert variant="warning">{text.sheet.unmatched(unmatched.join(", "))}</Alert>
          )}
        </>
      )}
      {file && (
        <a
          href={answerFilePath(importId)}
          target="_blank"
          rel="noreferrer"
          className="self-start text-sm font-semibold text-primary underline"
        >
          {text.sheet.openFile}
        </a>
      )}
    </section>
  );
}
