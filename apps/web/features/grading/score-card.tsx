import { formatDateTime } from "@/lib/dates";
import { getMessages } from "@/lib/i18n";
import type { AttemptReview } from "@/services/attempts";

/** What an attempt scored, or why there is no score yet. */
export function ScoreCard({ review, isAuthor }: { review: AttemptReview; isAuthor?: boolean }) {
  const { assignments, learn, results: text } = getMessages();
  const { result, number, submittedAt, isReleased } = review;
  return (
    <section aria-label={text.title} className="flex flex-col gap-1 rounded-lg border bg-card p-5">
      {!result && <p className="font-medium">{text.submitted}</p>}
      {result && result.score !== null && (
        <p className="text-2xl font-semibold">{text.score(result.score, result.maxScore)}</p>
      )}
      {result && result.passed !== null && (
        <p className={result.passed ? "font-medium text-success" : "font-medium"}>
          {result.passed ? text.passed : text.failed}
        </p>
      )}
      {!result && <p>{text.notReleased}</p>}
      {result && result.score === null && (
        <p>{isAuthor ? assignments.waiting(result.pendingCount) : text.waiting}</p>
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
  );
}
