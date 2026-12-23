import type { Metadata } from "next";
import Link from "next/link";
import { ConfirmAction } from "@/components/confirm-action";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { deleteImportAction } from "@/features/imports/actions";
import { findImport } from "@/features/imports/find-import";
import { FailedImport, WaitForImport } from "@/features/imports/import-status";
import { Review } from "@/features/imports/review";
import { requireAdult } from "@/lib/auth/current-user";
import { getMessages } from "@/lib/i18n";
import { importFilePath, type ReviewStatus } from "@/lib/import-schemas";
import { missingNumbers } from "@/lib/missing-numbers";

const { imports: text } = getMessages();
const LONG_WAIT_MS = 2 * 60 * 1000;

export const metadata: Metadata = { title: text.title };

const hasWaitedLong = (since: Date) => Date.now() - since.getTime() > LONG_WAIT_MS;

export default async function ImportPage({ params }: PageProps<"/imports/[importId]">) {
  const { claims } = await requireAdult();
  const document = await findImport(claims, (await params).importId);
  const { id, status, questions } = document;
  const missing = missingNumbers(questions.map(({ number }) => number));
  const count = (wanted: ReviewStatus) =>
    questions.filter((question) => question.status === wanted).length;
  return (
    <>
      <div className="flex flex-col gap-3">
        <Link href="/imports" className="self-start text-sm font-medium text-primary underline">
          {text.title}
        </Link>
        <h1 className="text-2xl font-semibold wrap-anywhere">{document.fileName}</h1>
        {status === "ready" && (
          <p className="text-muted-foreground">
            {text.counts(count("pending"), count("approved"), count("rejected"))}
          </p>
        )}
        <div className="flex flex-wrap gap-3">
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
          {(document.method === "rules" || missing.length > 0) && (
            <div className="flex flex-col gap-3">
              {document.method === "rules" && <Alert>{text.byRules}</Alert>}
              {missing.length > 0 && <Alert>{text.missingNumbers(missing.join(", "))}</Alert>}
            </div>
          )}
          <Review importId={id} pages={document.pages} questions={questions} />
        </>
      )}
    </>
  );
}
