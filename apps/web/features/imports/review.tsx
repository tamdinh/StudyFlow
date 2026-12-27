"use client";

import { Plus } from "lucide-react";
import Link from "@/components/link";
import { useId, useRef, useState, useSyncExternalStore } from "react";
import { ConfirmAction } from "@/components/confirm-action";
import { QuestionView } from "@/components/question/question-view";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { usePendingAction } from "@/components/use-pending-action";
import { imageIds } from "@studyflow/question-schema";
import { getMessages } from "@/lib/i18n";
import { isUnsure, type FoundQuestion, type Reread, type Rereads } from "@/lib/import-schemas";
import { cn } from "@/lib/utils";
import {
  approveFoundQuestionAction,
  approveFoundQuestionsAction,
  changeFoundPictureAction,
  setRejectedAction,
} from "./actions";
import { publishQuestionAction } from "@/features/questions/actions";
import { CropPicture } from "./crop-picture";
import { DocumentWorkspace } from "./document-workspace";
import { RereadPanel } from "./reread-panel";
import type { SourcePageData } from "./source-page";

type ReviewProps = {
  importId: string;
  pages: SourcePageData[];
  questions: FoundQuestion[];
  rereads: Rereads;
};

const hashListeners = (listener: () => void) => {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
};

const isDoubtful = ({ warnings, confidence, problems }: FoundQuestion) =>
  warnings.length > 0 || confidence !== "high" || problems.length > 0;

/** The document on one side, and on the other one question of it at a time. */
export function Review({ importId, pages, questions, rereads }: ReviewProps) {
  const text = getMessages().imports;
  // The editor comes back with the question it was opened from after the "#".
  const fromAddress = useSyncExternalStore(
    hashListeners,
    () => window.location.hash.slice(1),
    () => "",
  );
  const [picked, setPicked] = useState<string>();
  const [turnedTo, setTurnedTo] = useState<number>();
  const documentBox = useRef<HTMLElement>(null);
  const foundId = useId();
  const [isAdding, setAdding] = useState(false);

  const current =
    questions.find(({ id }) => id === (picked ?? fromAddress)) ??
    questions.find(({ status }) => status === "pending") ??
    questions[0];
  const index = current ? questions.indexOf(current) : 0;
  const labelOf = (question: FoundQuestion) =>
    question.number ?? `(${questions.indexOf(question) + 1})`;
  const whole = questions.filter(
    ({ status, problems }) => status === "pending" && problems.length === 0,
  );
  // Those with a warning are approved one by one.
  const sure = whole.filter(({ confidence, warnings }) => !isUnsure(confidence, warnings));
  const unsure = whole.length - sure.length;
  // Nor together: one whose new reading waits for a choice.
  const complete = sure.filter(({ id }) => !rereads.byQuestion[id]);
  const doubtful = complete.filter(isDoubtful).length;

  const pictured = pages.filter(({ hasImage }) => hasImage);
  const showsAdd = isAdding || rereads.added !== null;

  const pick = (id: string) => {
    setPicked(id);
    setTurnedTo(undefined);
  };
  const showDocument = () => {
    setTurnedTo(undefined);
    // On a phone the document is above the questions, not beside them.
    documentBox.current?.scrollIntoView();
  };
  /** After a question is confirmed, on to the next one that still waits. */
  const advance = () => {
    const next = [...questions.slice(index + 1), ...questions.slice(0, index)].find(
      ({ status }) => status === "pending",
    );
    if (next) pick(next.id);
    else if (current) setPicked(current.id);
  };

  return (
    <DocumentWorkspace
      importId={importId}
      pages={pages}
      pageNumber={turnedTo ?? current?.pageNumber ?? null}
      onTurn={setTurnedTo}
      region={current?.region ?? null}
      regionPage={current?.pageNumber ?? null}
      spots={(page) =>
        questions.flatMap((question) =>
          question.pageNumber === page && question.region
            ? [{ id: question.id, label: labelOf(question), region: question.region }]
            : [],
        )
      }
      onPick={pick}
      hint={text.documentHint}
      documentRef={documentBox}
      back={
        current && (
          <a
            href={`#${current.id}`}
            className="self-start text-sm font-semibold text-primary underline lg:hidden"
          >
            {text.backToQuestion}
          </a>
        )
      }
    >
      <section aria-labelledby={foundId} className="flex min-w-0 flex-col gap-4">
        <h2 id={foundId} className="sr-only">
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
        {unsure > 0 && <p className="text-sm text-muted-foreground">{text.unsureLeft(unsure)}</p>}
        <ol aria-label={text.chips} className="flex flex-wrap gap-2">
          {questions.map((question) => {
            const needsLook = question.status === "pending" && isDoubtful(question);
            const state =
              question.status !== "pending"
                ? text[question.status]
                : needsLook
                  ? text.needsLook
                  : text.waitingReview;
            return (
              <li key={question.id}>
                <button
                  type="button"
                  aria-label={text.chip(labelOf(question), state)}
                  aria-current={question === current ? "step" : undefined}
                  onClick={() => pick(question.id)}
                  className={cn(
                    "flex h-12 min-w-12 items-center justify-center gap-1 rounded-md border-2 border-input bg-card px-2.5 font-bold aria-[current]:border-primary aria-[current]:ring-3 aria-[current]:ring-primary",
                    needsLook && "bg-warning text-warning-foreground",
                    question.status === "approved" && "border-success bg-success-soft text-success",
                    question.status === "rejected" && "text-muted-foreground line-through",
                  )}
                >
                  {labelOf(question)}
                  {needsLook && <span aria-hidden="true">!</span>}
                </button>
              </li>
            );
          })}
        </ol>
        {showsAdd ? (
          <RereadPanel
            importId={importId}
            pages={pictured}
            question={null}
            pageNumber={turnedTo ?? current?.pageNumber ?? 1}
            region={null}
            reread={rereads.added}
            onClose={() => setAdding(false)}
            onApplied={(id) => {
              setAdding(false);
              pick(id);
            }}
          />
        ) : (
          <Button
            size="sm"
            variant="outline"
            className="self-start"
            onClick={() => setAdding(true)}
          >
            <Plus aria-hidden className="size-4" />
            {text.reread.add}
          </Button>
        )}
        {current && (
          <>
            <FoundCard
              key={current.id}
              importId={importId}
              pages={pictured}
              reread={rereads.byQuestion[current.id] ?? null}
              question={current}
              label={labelOf(current)}
              onShow={showDocument}
              onApproved={advance}
            />
            <div className="flex flex-wrap justify-between gap-3">
              <Button
                variant="outline"
                disabled={index === 0}
                onClick={() => pick(questions[index - 1]!.id)}
              >
                {text.previousQuestion}
              </Button>
              <Button
                variant="outline"
                disabled={index === questions.length - 1}
                onClick={() => pick(questions[index + 1]!.id)}
              >
                {text.nextQuestion}
              </Button>
            </div>
          </>
        )}
      </section>
    </DocumentWorkspace>
  );
}

type FoundCardProps = {
  importId: string;
  /** Those that have a picture. */
  pages: SourcePageData[];
  question: FoundQuestion;
  reread: Reread | null;
  label: string;
  onShow: () => void;
  onApproved: () => void;
};

const confidenceColors = {
  high: "border-success/40 bg-success-soft text-success",
  medium: "border-warning bg-warning text-warning-foreground",
  low: "border-destructive/40 bg-destructive/5 text-destructive",
};

function FoundCard({ importId, pages, question, label, ...props }: FoundCardProps) {
  const { reread, onShow, onApproved } = props;
  const { form, imports: text, questions } = getMessages();
  const titleId = useId();
  const [error, setError] = useState<string>();
  const { pending, isRunning, start } = usePendingAction();
  const [cropping, setCropping] = useState(false);
  const [isRereading, setRereading] = useState(false);
  const { id, status, problems, input, questionId, bank } = question;
  const { body } = input;

  const run = (
    name: string,
    action: () => Promise<{ ok: true } | { ok: false; error: string }>,
    done?: () => void,
  ) =>
    start(name, async () => {
      const result = await action().catch(
        () => ({ ok: false, error: form.requestFailed }) as const,
      );
      setError(result.ok ? undefined : result.error);
      if (result.ok) done?.();
    });
  const warnings: Partial<Record<string, string>> = text.warnings;

  return (
    <article
      id={id}
      aria-labelledby={titleId}
      className="flex scroll-mt-4 flex-col gap-4 rounded-lg border bg-card p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={titleId} className="font-heading text-xl font-bold">
          {text.question(label)}
          <span className="font-sans text-base font-normal text-muted-foreground">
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
      {status === "pending" && question.warnings.length > 0 && (
        <ul className="list-disc rounded-md bg-warning py-3 pr-3 pl-8 font-medium text-warning-foreground">
          {question.warnings.map((code) => warnings[code] && <li key={code}>{warnings[code]}</li>)}
        </ul>
      )}
      {status !== "rejected" && <QuestionView {...body} />}
      {status === "pending" && (isRereading || reread) && (
        <RereadPanel
          importId={importId}
          pages={pages}
          question={{ id, label }}
          pageNumber={question.pageNumber}
          region={question.region}
          reread={reread}
          onClose={() => setRereading(false)}
          onApplied={() => setRereading(false)}
        />
      )}
      {status === "pending" &&
        (cropping ? (
          <CropPicture
            importId={importId}
            pages={pages}
            pageNumber={question.pageNumber}
            region={question.region}
            onCut={async (assetId, width) =>
              (await changeFoundPictureAction(id, assetId, width)).ok
            }
            onClose={() => setCropping(false)}
          />
        ) : (
          <div className="flex flex-wrap gap-2">
            {pages.length > 0 && (
              <Button size="sm" variant="outline" onClick={() => setCropping(true)}>
                {text.cutPicture}
              </Button>
            )}
            {imageIds(body.content.prompt).length > 0 && (
              <Button
                size="sm"
                variant="outline"
                disabled={pending}
                pending={isRunning("removePicture")}
                onClick={() => run("removePicture", () => changeFoundPictureAction(id, null))}
              >
                {text.removePicture}
              </Button>
            )}
          </div>
        ))}
      {status === "pending" && problems.length > 0 && (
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
      {questionId && bank?.hasDraft && !bank.isArchived && (
        <div className="flex flex-wrap items-center gap-3 rounded-md border-2 border-warning px-4 py-3">
          <p className="font-medium">{text.unpublishedFix}</p>
          <Button
            size="sm"
            disabled={pending}
            pending={isRunning("publishFix")}
            onClick={() => run("publishFix", () => publishQuestionAction(questionId))}
          >
            {text.publishFix}
          </Button>
        </div>
      )}
      {error && <Alert variant="error">{error}</Alert>}
      <div className="flex flex-wrap gap-2">
        {status === "pending" && (
          <>
            {problems.length === 0 && (
              <Button
                disabled={pending}
                className="max-sm:w-full"
                pending={isRunning("approve")}
                onClick={() => run("approve", () => approveFoundQuestionAction(id), onApproved)}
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
            {!reread && (
              <Button
                size="sm"
                variant="outline"
                aria-expanded={isRereading}
                onClick={() => setRereading(!isRereading)}
              >
                {text.reread.open}
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              pending={isRunning("reject")}
              onClick={() => run("reject", () => setRejectedAction(id, true))}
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
            pending={isRunning("undoReject")}
            onClick={() => run("undoReject", () => setRejectedAction(id, false))}
          >
            {text.undoReject}
          </Button>
        )}
        {status === "approved" &&
          (questionId ? (
            <>
              {!bank?.isArchived && (
                <Link
                  href={`/questions/${questionId}/edit?from=import`}
                  className={buttonVariants({ size: "sm" })}
                >
                  {text.editQuestion}
                </Link>
              )}
              <Link
                href={`/questions/${questionId}`}
                className={buttonVariants({ size: "sm", variant: "outline" })}
              >
                {text.openQuestion}
              </Link>
            </>
          ) : (
            <p className="self-center text-sm text-muted-foreground">{text.questionDeleted}</p>
          ))}
        <Button size="sm" variant="outline" className="lg:hidden" onClick={onShow}>
          {text.show}
        </Button>
      </div>
    </article>
  );
}
