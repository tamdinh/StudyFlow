import type { Metadata } from "next";
import Link from "@/components/link";
import { ConfirmAction } from "@/components/confirm-action";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { deleteImportAction } from "@/features/imports/actions";
import { findImport } from "@/features/imports/find-import";
import { FailedImport, WaitForImport } from "@/features/imports/import-status";
import { Review } from "@/features/imports/review";
import { requireAdult } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { answerSheetPath, importFilePath, type ReviewStatus } from "@/lib/import-schemas";
import { missingNumbers } from "@/lib/missing-numbers";
import { getRereads } from "@/services/imports/rereads";
import { cn } from "@/lib/utils";
import { lacksAnswer } from "@studyflow/question-schema";

const { imports: text } = getMessages();
const LONG_WAIT_MS = 2 * 60 * 1000;

export const metadata: Metadata = { title: text.title };

const hasWaitedLong = (since: Date) => Date.now() - since.getTime() > LONG_WAIT_MS;

export default async function ImportPage({ params }: PageProps<"/imports/[importId]">) {
  const { claims } = await requireAdult();
  const document = await findImport(claims, (await params).importId);
  const { id, status, questions } = document;
  const rereads = await getRereads(getDatabase(), claims, id);
  const missing = missingNumbers(questions.map(({ number }) => number));
  const unanswered = questions.filter(
    ({ status, input }) => status === "pending" && lacksAnswer(input.body),
  ).length;
  const count = (wanted: ReviewStatus) =>
    questions.filter((question) => question.status === wanted).length;
  return (
    <>
      {/* Kept low, so that the document starts high up on the screen. */}
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <div className="flex min-w-0 flex-col gap-1">
          <Link href="/exams" className="self-start font-semibold text-primary underline">
            {text.toLibrary}
          </Link>
          <h1 className="text-3xl font-extrabold wrap-anywhere">{document.fileName}</h1>
          {status === "ready" && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <p
                role="status"
                className={cn("font-bold", count("pending") > 0 ? "text-pen" : "text-success")}
              >
                {count("pending") > 0 ? text.left(count("pending")) : text.allSeen}
              </p>
              <p className="text-muted-foreground">
                {text.counts(count("pending"), count("approved"), count("rejected"))}
              </p>
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-3">
          {document.exam && count("approved") > 0 && (
            <Link
              href={`/exams/${document.exam.id}/preview`}
              className={buttonVariants({ size: "sm" })}
            >
              {text.tryOut}
            </Link>
          )}
          {status === "ready" && questions.length > 0 && (
            <Link
              href={answerSheetPath(id)}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              {text.sheet.open}
            </Link>
          )}
          <a
            href={importFilePath(id)}
            target="_blank"
            rel="noreferrer"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            {text.openFile}
          </a>
          <ConfirmAction
            size="sm"
            label={text.delete}
            title={text.deleteTitle}
            hint={text.deleteHint}
            action={deleteImportAction.bind(null, id)}
            returnTo="/imports"
          />
        </div>
      </div>
      {(status === "queued" || status === "processing") && (
        <WaitForImport isLong={status === "queued" && hasWaitedLong(document.updatedAt)} />
      )}
      {status === "failed" && (
        <FailedImport importId={id} errorCode={document.errorCode} canRetry={document.canRetry} />
      )}
      {document.exam && (
        <div className="rounded-lg border bg-card px-4 py-3">
          <p>
            {document.exam.status === "draft" ? text.draftExam : text.finishedExam}{" "}
            <Link
              href={`/exams/${document.exam.id}`}
              className="font-medium text-primary underline wrap-anywhere"
            >
              {document.exam.title}
            </Link>
          </p>
          <p className="text-sm text-muted-foreground">
            {document.exam.status === "draft" ? text.draftExamHint : text.finishedExamHint}
          </p>
        </div>
      )}
      {status === "ready" && (
        <>
          {unanswered > 0 && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border-2 border-warning bg-card px-4 py-3">
              <p className="font-bold">{text.sheet.lacking(unanswered)}</p>
              <Link href={answerSheetPath(id)} className={buttonVariants({ size: "sm" })}>
                {text.sheet.add}
              </Link>
            </div>
          )}
          {(document.method === "rules" || missing.length > 0) && (
            <div className="flex flex-col gap-3">
              {document.method === "rules" && <Alert>{text.byRules}</Alert>}
              {missing.length > 0 && <Alert>{text.missingNumbers(missing.join(", "))}</Alert>}
            </div>
          )}
          <Review importId={id} pages={document.pages} questions={questions} rereads={rereads} />
        </>
      )}
    </>
  );
}
