"use client";

import Link from "next/link";
import { useId, useRef, useState, useTransition } from "react";
import { ConfirmAction } from "@/components/confirm-action";
import { QuestionView } from "@/components/question/question-view";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { getMessages } from "@/lib/i18n";
import type { FoundQuestion } from "@/lib/import-schemas";
import { cn } from "@/lib/utils";
import {
  approveFoundQuestionAction,
  approveFoundQuestionsAction,
  setRejectedAction,
} from "./actions";
import { SourcePage, type SourcePageData } from "./source-page";

type ReviewProps = { importId: string; pages: SourcePageData[]; questions: FoundQuestion[] };

/** The document on one side, and what was found in it on the other. */
export function Review({ importId, pages, questions }: ReviewProps) {
  const text = getMessages().imports;
  const [shown, setShown] = useState<{ page: number; questionId?: string }>({
    page: pages[0]?.number ?? 1,
  });
  const documentBox = useRef<HTMLElement>(null);
  const documentId = useId();
  const foundId = useId();
  const page = pages.find(({ number }) => number === shown.page) ?? pages[0];
  const chosen = questions.find(({ id }) => id === shown.questionId);

  const complete = questions.filter(
    ({ status, problems }) => status === "pending" && problems.length === 0,
  );
  const doubtful = complete.filter(
    ({ warnings, confidence }) => warnings.length > 0 || confidence !== "high",
  ).length;

  const show = (question: FoundQuestion) => {
    setShown({ page: question.pageNumber, questionId: question.id });
    // On a phone the document is above the questions, not beside them.
    if (window.matchMedia("(width < 64rem)").matches) documentBox.current?.scrollIntoView();
  };

  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <section
        ref={documentBox}
        aria-labelledby={documentId}
        className="flex max-h-[70dvh] min-w-0 flex-col gap-3 rounded-lg border bg-card p-4 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)]"
      >
        <h2 id={documentId} className="font-semibold">
          {text.document}
        </h2>
        {pages.length > 1 && (
          <nav aria-label={getMessages().questions.pages} className="flex flex-wrap gap-2">
            {pages.map(({ number }) => (
              <Button
                key={number}
                size="sm"
                variant={number === page?.number ? "default" : "outline"}
                aria-label={text.page(number)}
                aria-current={number === page?.number ? "page" : undefined}
                onClick={() => setShown({ page: number })}
              >
                {number}
              </Button>
            ))}
          </nav>
        )}
        {chosen && (
          <a
            href={`#${chosen.id}`}
            className="self-start text-sm font-medium text-primary underline lg:hidden"
          >
            {text.backToQuestion}
          </a>
        )}
        <div
          data-scroll-box
          tabIndex={0}
          role="group"
          aria-labelledby={documentId}
          className="min-h-0 overflow-y-auto outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {page && (
            <SourcePage importId={importId} page={page} region={chosen ? chosen.region : null} />
          )}
        </div>
      </section>
      <section aria-labelledby={foundId} className="flex min-w-0 flex-col gap-4">
        <h2 id={foundId} className="font-semibold">
          {text.found}
        </h2>
        {complete.length > 1 && (
          <ConfirmAction
            variant="default"
            label={text.approveAll(complete.length)}
            title={text.approveAllTitle(complete.length)}
            hint={text.approveAllHint(doubtful)}
            action={approveFoundQuestionsAction.bind(
              null,
              importId,
              complete.map(({ id }) => id),
            )}
          />
        )}
        <ol className="flex flex-col gap-4">
          {questions.map((question, index) => (
            <FoundCard
              key={question.id}
              importId={importId}
              question={question}
              label={question.number ?? `(${index + 1})`}
              isShown={question.id === shown.questionId}
              onShow={() => show(question)}
            />
          ))}
        </ol>
      </section>
    </div>
  );
}

type FoundCardProps = {
  importId: string;
  question: FoundQuestion;
  label: string;
  isShown: boolean;
  onShow: () => void;
};

const confidenceColors = {
  high: "border-success/40 bg-success/5 text-success",
  medium: "border-ring/40 bg-accent text-accent-foreground",
  low: "border-destructive/40 bg-destructive/5 text-destructive",
};

function FoundCard({ importId, question, label, isShown, onShow }: FoundCardProps) {
  const { form, imports: text, questions } = getMessages();
  const titleId = useId();
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const { id, status, problems, input } = question;
  const { body } = input;

  const run = (action: () => Promise<{ ok: true } | { ok: false; error: string }>) =>
    startTransition(async () => {
      const result = await action().catch(
        () => ({ ok: false, error: form.requestFailed }) as const,
      );
      setError(result.ok ? undefined : result.error);
    });
  const warnings: Partial<Record<string, string>> = text.warnings;

  return (
    <li id={id} className="scroll-mt-4">
      <article
        aria-labelledby={titleId}
        className={cn(
          "flex flex-col gap-4 rounded-lg border bg-card p-4",
          isShown && "border-primary",
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id={titleId} className="font-medium">
            {text.question(label)}
            <span className="font-normal text-muted-foreground">
              {` · ${questions.types[body.content.type]} · ${questions.points(input.details.score)}`}
            </span>
          </h3>
          {status === "pending" ? (
            <span
              className={cn(
                "rounded-full border px-2.5 py-0.5 text-xs font-medium",
                confidenceColors[question.confidence],
              )}
            >
              {text.confidence[question.confidence]}
            </span>
          ) : (
            <span className="text-sm font-medium">{text[status]}</span>
          )}
        </div>
        {status === "pending" && (
          <>
            {question.warnings.length > 0 && (
              <ul className="list-disc rounded-md bg-accent py-2 pr-3 pl-7 text-sm text-accent-foreground">
                {question.warnings.map(
                  (code) => warnings[code] && <li key={code}>{warnings[code]}</li>,
                )}
              </ul>
            )}
            <QuestionView {...body} />
            {problems.length > 0 && (
              <div className="rounded-md border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive">
                <p className="font-medium">{text.toComplete}</p>
                <ul className="mt-1 list-disc pl-5">
                  {problems.map(({ code, question: part }) => (
                    <li key={`${part ?? 0}-${code}`}>
                      {part && `${questions.subquestion(part)}: `}
                      {questions.problems[code]}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
        {error && <Alert variant="error">{error}</Alert>}
        <div className="flex flex-wrap gap-2">
          {status === "pending" && (
            <>
              {problems.length === 0 && (
                <Button
                  size="sm"
                  disabled={pending}
                  onClick={() => run(() => approveFoundQuestionAction(id))}
                >
                  {text.approve}
                </Button>
              )}
              <Link
                href={`/imports/${importId}/questions/${id}`}
                className={buttonVariants({
                  size: "sm",
                  variant: problems.length === 0 ? "outline" : "default",
                })}
              >
                {text.edit}
              </Link>
              <Button
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={() => run(() => setRejectedAction(id, true))}
              >
                {text.reject}
              </Button>
            </>
          )}
          {status === "rejected" && (
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => run(() => setRejectedAction(id, false))}
            >
              {text.undoReject}
            </Button>
          )}
          {status === "approved" &&
            (question.questionId ? (
              <Link
                href={`/questions/${question.questionId}`}
                className={buttonVariants({ size: "sm", variant: "outline" })}
              >
                {text.openQuestion}
              </Link>
            ) : (
              <p className="self-center text-sm text-muted-foreground">{text.questionDeleted}</p>
            ))}
          <Button size="sm" variant="outline" onClick={onShow}>
            {text.show}
          </Button>
        </div>
      </article>
    </li>
  );
}
