"use client";

import type { PageRegion } from "@studyflow/database/schema";
import { Camera as CameraIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { QuestionView } from "@/components/question/question-view";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { usePendingAction } from "@/components/use-pending-action";
import { redraw } from "@/features/questions/upload-image";
import { getMessages } from "@/lib/i18n";
import {
  FOUND_ID_HEADER,
  rereadPath,
  uploadResponseSchema,
  type Reread,
} from "@/lib/import-schemas";
import { applyRereadAction, discardRereadAction, requestRereadAction } from "./actions";
import { PageFrame, usePageFrame } from "./page-frame";
import type { SourcePageData } from "./source-page";

const REFRESH_MS = 3000;
const LONG_WAIT_MS = 2 * 60 * 1000;
/** Larger than a question's own picture, so that small print stays readable. */
const PHOTO_SIDE = 2400;
/** Added around the old frame, which is as tight as the letters. */
const MARGIN = 0.01;

const everySecond = (listener: () => void) => {
  const timer = setInterval(listener, 1000);
  return () => clearInterval(timer);
};

const widened = (region: PageRegion): PageRegion => {
  const x = Math.max(0, region.x - MARGIN);
  const y = Math.max(0, region.y - MARGIN);
  return {
    x,
    y,
    width: Math.min(1 - x, region.width + 2 * MARGIN),
    height: Math.min(1 - y, region.height + 2 * MARGIN),
  };
};

type RereadPanelProps = {
  importId: string;
  /** Those that have a picture. */
  pages: SourcePageData[];
  /** The question to read again, and what it is called. Null for one that was missed. */
  question: { id: string; label: string } | null;
  /** Where to start the frame. */
  pageNumber: number;
  region: PageRegion | null;
  reread: Reread | null;
  onClose: () => void;
  /** With the id of the question that was changed or added. */
  onApplied: (foundId: string) => void;
};

/**
 * Has one question read again, from a frame on its page or from a new photo, and shows what was read
 * before anything changes.
 */
export function RereadPanel({ importId, pages, question, reread, ...props }: RereadPanelProps) {
  const { form, imports, questions } = getMessages();
  const text = imports.reread;
  const router = useRouter();
  const titleId = useId();
  const photo = useRef<HTMLInputElement>(null);
  const start = { pageNumber: props.pageNumber, region: props.region && widened(props.region) };
  const frame = usePageFrame(pages, start);
  const { pending, isRunning, start: run } = usePendingAction();
  const [error, setError] = useState<string>();
  const [isChoosing, setChoosing] = useState(false);
  const isReading = reread?.status === "queued" || reread?.status === "processing";
  const isLong = useSyncExternalStore(
    everySecond,
    () => reread?.status === "queued" && Date.now() - reread.createdAt.getTime() > LONG_WAIT_MS,
    () => false,
  );

  useEffect(() => {
    if (!isReading) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [isReading, router]);

  const act = (name: string, action: () => Promise<string | undefined>) =>
    run(name, async () => setError(await action().catch(() => form.requestFailed)));

  const readRegion = () =>
    act("read", async () => {
      const result = await requestRereadAction(
        importId,
        question?.id ?? null,
        frame.number,
        frame.area,
      );
      if (!result.ok) return result.error;
      setChoosing(false);
      return undefined;
    });

  const readPhoto = (file: File) =>
    act("photo", async () => {
      const body = await redraw(file, PHOTO_SIDE).catch(() => null);
      if (!body) return imports.uploadErrors.type;
      const response = await fetch(rereadPath(importId), {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          ...(question && { [FOUND_ID_HEADER]: question.id }),
        },
        body,
      });
      // The server's own errors are not JSON. They are not a problem with the user's network.
      const answer: unknown = await response.json().catch(() => null);
      const parsed = uploadResponseSchema.safeParse(answer);
      if (!parsed.success) return response.status >= 500 ? form.serverError : form.failed;
      if ("error" in parsed.data) return imports.uploadErrors[parsed.data.error];
      setChoosing(false);
      router.refresh();
      return undefined;
    });

  const discard = (then?: () => void) =>
    act("discard", async () => {
      const result = await discardRereadAction(reread!.id);
      if (!result.ok) return result.error;
      then?.();
      return undefined;
    });

  const apply = () =>
    act("apply", async () => {
      const result = await applyRereadAction(reread!.id);
      if (!result.ok) return result.error;
      props.onApplied(result.id);
      return undefined;
    });

  const failures: Partial<Record<string, string>> = { ...imports.failures, ...text.failures };
  const warnings: Partial<Record<string, string>> = imports.warnings;
  const result = isChoosing ? null : reread?.result;
  const title = result
    ? question
      ? text.result(question.label)
      : text.addResult(result.number)
    : question
      ? text.title(question.label)
      : text.addTitle;

  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-col gap-3 rounded-lg border-2 border-primary bg-card p-4"
    >
      <h4 id={titleId} className="font-heading text-lg font-bold">
        {title}
      </h4>
      {error && <Alert variant="error">{error}</Alert>}
      {isReading ? (
        <>
          <Alert>
            <Spinner className="mr-2 inline align-text-bottom" />
            {isLong ? text.readingLong : text.reading}
          </Alert>
          <Button
            size="sm"
            variant="outline"
            className="self-start"
            pending={isRunning("discard")}
            onClick={() => discard(props.onClose)}
          >
            {text.cancel}
          </Button>
        </>
      ) : result ? (
        <>
          <p className="text-sm text-muted-foreground">
            {`${questions.types[result.input.body.content.type]} · ${imports.confidence[result.confidence]}`}
          </p>
          {result.warnings.length > 0 && (
            <ul className="list-disc rounded-md bg-warning py-3 pr-3 pl-8 font-medium text-warning-foreground">
              {result.warnings.map(
                (code) => warnings[code] && <li key={code}>{warnings[code]}</li>,
              )}
            </ul>
          )}
          <QuestionView {...result.input.body} />
          {result.problems.length > 0 && (
            <div className="rounded-md border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive">
              <p className="font-medium">{imports.toComplete}</p>
              <ul className="mt-1 list-disc pl-5">
                {result.problems.map(({ code, question: part }) => (
                  <li key={`${part ?? 0}-${code}`}>
                    {part && `${questions.subquestion(part)}: `}
                    {questions.problems[code]}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {question && <p className="text-sm text-muted-foreground">{text.compare}</p>}
          <div className="flex flex-wrap gap-2">
            <Button
              className="max-sm:w-full"
              disabled={pending}
              pending={isRunning("apply")}
              onClick={apply}
            >
              {question ? text.use : text.insert}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              pending={isRunning("discard")}
              onClick={() => discard(props.onClose)}
            >
              {question ? text.keep : text.drop}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => setChoosing(true)}
            >
              {text.again}
            </Button>
          </div>
        </>
      ) : (
        <>
          {reread?.status === "failed" && (
            <Alert variant="error">
              {failures[reread.errorCode ?? ""] ?? imports.failures.unavailable}
            </Alert>
          )}
          {pages.length > 0 && (
            <>
              <PageFrame
                importId={importId}
                pages={pages}
                frame={frame}
                labels={{ pages: text.pages, area: text.area, hint: text.hint }}
              />
              <Button
                className="self-start max-sm:w-full"
                disabled={!frame.isLoaded || pending}
                pending={isRunning("read")}
                onClick={readRegion}
              >
                {text.read}
              </Button>
            </>
          )}
          <p className="text-sm text-muted-foreground">
            {pages.length > 0 ? text.photoHint : text.noPages}
          </p>
          <input
            ref={photo}
            type="file"
            accept="image/*,.heic,.heif"
            aria-label={text.photo}
            className="sr-only"
            tabIndex={-1}
            onChange={(event) => {
              const file = event.target.files?.[0];
              // So that choosing the same file again is noticed.
              event.target.value = "";
              if (file) readPhoto(file);
            }}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              pending={isRunning("photo")}
              onClick={() => photo.current?.click()}
            >
              <CameraIcon aria-hidden className="size-5" />
              {text.photo}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => (reread ? discard(props.onClose) : props.onClose())}
            >
              {form.cancel}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
