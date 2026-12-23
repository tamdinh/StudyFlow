"use client";

import { isAnswered } from "@studyflow/question-schema";
import { Timer } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ConfirmAction } from "@/components/confirm-action";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { ExamView, type ExamViewQuestion } from "./exam-view";
import { useAutosave, type SavedQuestion } from "./use-autosave";

type ExamPlayerProps = {
  attemptId: string;
  title: string;
  /** Milliseconds, by the server's clock. Null when the time is not limited. */
  deadline: number | null;
  questions: (ExamViewQuestion & SavedQuestion)[];
  resultPath: string;
};

const subscribe = () => () => {};

/** Appears only in the browser, because it may have answers there that were not sent. */
export function ExamPlayer(props: ExamPlayerProps) {
  const isBrowser = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  if (!isBrowser) {
    return <p className="p-8 text-center text-muted-foreground">{getMessages().attempt.loading}</p>;
  }
  return <Player {...props} />;
}

const SUBMIT_RETRY_MS = 3000;

function Player({ attemptId, title, deadline, questions, resultPath }: ExamPlayerProps) {
  const { attempt: text } = getMessages();
  const router = useRouter();
  const [clockOffset, setClockOffset] = useState(0);
  const [isTimeUp, setIsTimeUp] = useState(false);
  const leave = () => {
    router.replace(resultPath);
    router.refresh();
  };
  const { answers, status, change, submit, reload } = useAutosave({
    attemptId,
    questions,
    onClosed: leave,
    onServerTime: setClockOffset,
  });

  // When the time is up, this hands in by itself, and tries again without a connection. The server
  // does the same with what was saved, even if this page never comes back.
  const handIn = useRef(async () => false);
  useEffect(() => {
    handIn.current = async () => {
      const isDone = await submit();
      if (isDone) leave();
      return isDone;
    };
  });
  useEffect(() => {
    if (!isTimeUp) return;
    let timer: ReturnType<typeof setTimeout>;
    let isCurrent = true;
    const attempt = async () => {
      const isDone = await handIn.current();
      if (!isDone && isCurrent) timer = setTimeout(() => void attempt(), SUBMIT_RETRY_MS);
    };
    void attempt();
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [isTimeUp]);

  const confirmSubmit = async (): Promise<ActionResult> =>
    (await submit()) ? { ok: true } : { ok: false, error: text.submitFailed };

  const unanswered = questions.filter(
    ({ id, content }) => !isAnswered(content, answers[id]?.answer ?? null),
  ).length;
  const marked = questions.filter(({ id }) => answers[id]?.markedForReview).length;
  const hasConflict = status === "conflict";
  const finish = !isTimeUp && !hasConflict && (
    <ConfirmAction
      variant="default"
      tone="dark"
      label={text.submit}
      title={text.submitTitle(unanswered, questions.length)}
      hint={text.submitHint(marked)}
      confirmLabel={text.submitNow}
      cancelLabel={text.keepWorking}
      action={confirmSubmit}
      returnTo={resultPath}
    />
  );
  return (
    <ExamView
      title={title}
      questions={questions}
      answers={answers}
      onChange={change}
      disabled={isTimeUp || hasConflict}
      status={
        <div className="flex items-center gap-4">
          <span
            role="status"
            className={cn(
              "text-sm text-muted-foreground",
              status === "offline" && "text-destructive",
            )}
          >
            {status === "saving" && text.save.saving}
            {status === "saved" && text.save.saved}
          </span>
          {deadline !== null && (
            <Countdown deadline={deadline - clockOffset} onTimeUp={() => setIsTimeUp(true)} />
          )}
        </div>
      }
      notice={
        <>
          {hasConflict && (
            <div className="flex flex-col gap-3">
              <Alert variant="error">{text.conflict}</Alert>
              <Button className="self-start" onClick={reload}>
                {text.reload}
              </Button>
            </div>
          )}
          {status === "offline" && <Alert variant="error">{text.save.offline}</Alert>}
          {isTimeUp && !hasConflict && <Alert>{text.timeUp}</Alert>}
        </>
      }
      finish={finish}
      lastStep={finish}
    />
  );
}

const WARNINGS = [5, 1];

/** Counts down to the deadline, given by this device's clock. */
function Countdown({ deadline, onTimeUp }: { deadline: number; onTimeUp: () => void }) {
  const { attempt: text } = getMessages();
  const [left, setLeft] = useState<number>();
  const timeUp = useRef(onTimeUp);
  useEffect(() => {
    timeUp.current = onTimeUp;
  });
  useEffect(() => {
    let isOver = false;
    const tick = () => {
      const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setLeft(seconds);
      if (seconds === 0 && !isOver) {
        isOver = true;
        timeUp.current();
      }
    };
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [deadline]);

  if (left === undefined) return null;
  const parts = [Math.floor(left / 3600), Math.floor(left / 60) % 60, left % 60];
  const shown = (parts[0] === 0 ? parts.slice(1) : parts)
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
  // Announced once each, instead of every second.
  const warning = WARNINGS.findLast((minutes) => left > 0 && left <= minutes * 60);
  return (
    <>
      <span
        role="timer"
        aria-label={text.timeLeft}
        className={cn(
          "flex items-center gap-2 text-2xl font-bold tabular-nums",
          warning && "text-destructive",
        )}
      >
        <Timer aria-hidden className="size-6" />
        {shown}
      </span>
      <span aria-live="polite" className="sr-only">
        {warning && text.timeWarning(warning)}
      </span>
    </>
  );
}
