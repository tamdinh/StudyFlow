import type { Metadata } from "next";
import Link from "next/link";
import { SubjectTile } from "@/components/subject-tile";
import { buttonVariants } from "@/components/ui/button";
import { requireAdult } from "@/lib/auth/current-user";
import { formatDateTime } from "@/lib/dates";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { outOfTen } from "@/lib/marks";
import { listSubmittedAttempts } from "@/services/assignments";

const { assignments, exams, results } = getMessages();
const text = results.ofChildren;

export const metadata: Metadata = { title: text.title };

export default async function ResultsPage() {
  const { claims } = await requireAdult();
  const attempts = await listSubmittedAttempts(getDatabase(), claims);
  return (
    <>
      <h1 className="text-3xl font-extrabold">{text.title}</h1>
      {attempts.length === 0 ? (
        <div className="rounded-lg border bg-card p-8 text-center">
          <p className="font-semibold">{text.none}</p>
          <p className="mt-1 text-muted-foreground">{text.noneHint}</p>
        </div>
      ) : (
        <ul className="divide-y divide-line rounded-lg border bg-card">
          {attempts.map((attempt) => (
            <li key={attempt.id} className="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4">
              <SubjectTile subject={attempt.subject} />
              <div className="min-w-48 flex-1">
                <p className="font-semibold wrap-anywhere">{attempt.title}</p>
                <p className="text-sm text-muted-foreground">
                  {attempt.student} · {text.submitted(formatDateTime(attempt.submittedAt))}
                </p>
              </div>
              {attempt.score === null ? (
                <span className="rounded-sm bg-warning px-2.5 py-1 text-sm font-semibold text-warning-foreground">
                  {assignments.waitingShort}
                </span>
              ) : (
                <span className="flex items-baseline gap-2">
                  <span className="font-hand text-4xl leading-none text-pen">
                    {outOfTen(attempt.score, attempt.maxScore)}
                  </span>
                  <span>{exams.library.points}</span>
                </span>
              )}
              <Link
                href={`/exams/${attempt.examId}/attempts/${attempt.id}`}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                {exams.library.attempt}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
