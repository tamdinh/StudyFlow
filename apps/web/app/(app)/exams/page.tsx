import type { Metadata } from "next";
import Link from "next/link";
import { StatusBadge } from "@/components/question/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { requireAdult } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { listExams } from "@/services/exams";

const { exams: text } = getMessages();

export const metadata: Metadata = { title: text.title };

export default async function ExamsPage({ searchParams }: PageProps<"/exams">) {
  const { claims } = await requireAdult();
  const archived = (await searchParams).view === "archived";
  const exams = await listExams(getDatabase(), claims, { archived });
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{text.title}</h1>
        <div className="flex flex-wrap gap-3">
          <Link
            href={archived ? "/exams" : "/exams?view=archived"}
            className={buttonVariants({ variant: "outline" })}
          >
            {archived ? text.showCurrent : text.showArchived}
          </Link>
          <Link href="/exams/new" className={buttonVariants()}>
            {text.create}
          </Link>
        </div>
      </div>
      {exams.length === 0 ? (
        <div className="rounded-lg border border-dashed bg-card p-6">
          <p className="font-medium">{archived ? text.noneArchived : text.none}</p>
          {!archived && <p className="mt-1 text-muted-foreground">{text.noneHint}</p>}
        </div>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {exams.map((exam) => (
            <li key={exam.id}>
              <Link
                href={`/exams/${exam.id}`}
                className="flex items-start justify-between gap-4 px-4 py-3 hover:bg-accent/50"
              >
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="font-medium wrap-anywhere">{exam.title}</span>
                  <span className="text-sm text-muted-foreground">
                    {[
                      text.modes[exam.mode],
                      exam.subject,
                      exam.grade,
                      text.questionCount(exam.questionCount),
                      exam.assignmentCount > 0 && text.assignmentCount(exam.assignmentCount),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  {exam.ungradedCount > 0 && (
                    <span className="text-sm font-medium text-accent-foreground">
                      {text.ungradedCount(exam.ungradedCount)}
                    </span>
                  )}
                </span>
                <StatusBadge status={exam.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
