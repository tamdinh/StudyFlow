import type { ReactNode } from "react";
import { Mascot } from "@/components/brand/mascot";
import { formatDateTime } from "@/lib/dates";
import { getMessages } from "@/lib/i18n";
import { outOfTen, praiseOf } from "@/lib/marks";
import type { AttemptReview } from "@/services/attempts";

type ResultPaperProps = {
  review: AttemptReview;
  isAuthor?: boolean;
  /** In place of the author's words, where they can be changed. */
  noteForm?: ReactNode;
  /** The questions with their answers. */
  children?: ReactNode;
};

/** A marked test: the score and the words in the frame at the top, as on paper. */
export function ResultPaper({ review, isAuthor, noteForm, children }: ResultPaperProps) {
  const { assignments, learn, results: text } = getMessages();
  const { result, number, submittedAt, isReleased, settings, student, questions } = review;
  const grades = questions?.flatMap((question) => question.grades) ?? [];
  const right = grades.filter(({ outcome }) => outcome === "correct").length;
  return (
    <div className="flex flex-col gap-7 rounded-xl border bg-card p-5 sm:p-10">
      <div className="flex flex-col items-center gap-1 text-center">
        <Mascot className="w-20" />
        <h1 className="text-3xl font-extrabold wrap-anywhere">{settings.title}</h1>
        <p className="text-muted-foreground wrap-anywhere">{text.of(student)}</p>
      </div>
      <section aria-label={text.title} className="flex flex-col gap-3">
        {!result ? (
          <div className="rounded-md bg-secondary px-4 py-3">
            <p className="font-bold">{text.submitted}</p>
            <p>{text.notReleased}</p>
          </div>
        ) : (
          <div className="flex flex-col border-2 border-foreground sm:flex-row">
            <div className="flex flex-col items-center border-foreground px-5 pt-3 pb-5 max-sm:border-b-2 sm:w-52 sm:shrink-0 sm:border-r-2">
              <h2 className="text-lg font-bold">{text.mark}</h2>
              <p className="font-hand text-8xl leading-none text-pen">
                {result.score === null ? "?" : outOfTen(result.score, result.maxScore)}
              </p>
              {result.score !== null && (
                <p className="text-muted-foreground">{text.score(result.score, result.maxScore)}</p>
              )}
              {result.passed !== null && (
                <p className={result.passed ? "font-bold text-success" : "font-bold text-pen"}>
                  {result.passed ? text.passed : text.failed}
                </p>
              )}
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-2 px-5 pt-3 pb-5">
              <h2 className="text-lg font-bold">{text.note}</h2>
              {noteForm ?? (
                <p className="font-hand text-3xl leading-snug text-pen wrap-anywhere">
                  {result.note ??
                    (result.score === null
                      ? text.praiseLater
                      : text.praise[praiseOf(result.score, result.maxScore)])}
                </p>
              )}
              {result.score === null && (
                <p>{isAuthor ? assignments.waiting(result.pendingCount) : text.waiting}</p>
              )}
              {grades.length > 0 && result.score !== null && (
                <p className="mt-auto text-muted-foreground">{text.right(right, grades.length)}</p>
              )}
            </div>
          </div>
        )}
        <p className="text-sm text-muted-foreground">
          {[
            learn.attempt(number),
            learn.submittedAt(formatDateTime(submittedAt)),
            isAuthor && !isReleased && assignments.notReleased,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </section>
      {children}
    </div>
  );
}
