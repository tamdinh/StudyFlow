import type { Metadata } from "next";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { assignmentFacts, describeAttempt } from "@/features/attempts/describe";
import { StartExam } from "@/features/attempts/start-exam";
import { requireLearner } from "@/features/students/find-student";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { listStudentAssignments } from "@/services/assignments";

const { attempt: text, learn, results } = getMessages();

export const metadata: Metadata = { title: learn.open };

export default async function AssignmentPage({
  params,
}: PageProps<"/learn/[studentId]/assignments/[assignmentId]">) {
  const { studentId, assignmentId } = await params;
  const { claims, student, isTheStudent } = await requireLearner(studentId);
  const assignments = await listStudentAssignments(getDatabase(), claims, student.id);
  const assignment = assignments.find(({ id }) => id === assignmentId) ?? notFound();
  const { attempts, availability, durationMinutes, maxAttempts } = assignment;
  const isInProgress = attempts.some(({ status }) => status === "in_progress");
  const path = `/learn/${student.id}`;
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <Link
        href={path}
        className="flex min-h-11 items-center self-start font-bold text-primary underline underline-offset-4"
      >
        {results.toDesk}
      </Link>
      <div className="flex flex-col gap-4 rounded-xl border bg-card p-6 sm:p-10">
        <h1 className="text-3xl font-extrabold wrap-anywhere">{assignment.title}</h1>
        <p className="text-muted-foreground">
          {[...assignmentFacts(assignment), learn.attempts(attempts.length, maxAttempts)].join(
            " · ",
          )}
        </p>
        {assignment.description && (
          <p className="whitespace-pre-wrap wrap-anywhere">{assignment.description}</p>
        )}
        {isInProgress || availability === "open" ? (
          <section className="flex flex-col gap-3">
            {!isInProgress && durationMinutes !== null && (
              <p className="rounded-md bg-secondary px-4 py-3">
                {text.startNotice(durationMinutes)}
              </p>
            )}
            {!isTheStudent && <p className="text-muted-foreground">{text.startOnParent}</p>}
            <StartExam
              studentId={student.id}
              assignmentId={assignment.id}
              label={isInProgress ? learn.continue : text.start}
            />
          </section>
        ) : (
          <Alert>{text.refused[availability]}</Alert>
        )}
      </div>
      {attempts.length > 0 && (
        <section aria-labelledby="attempts" className="flex flex-col gap-4">
          <h2 id="attempts" className="text-2xl font-bold">
            {learn.done}
          </h2>
          <ul className="divide-y divide-line rounded-lg border bg-card">
            {attempts.map((attempt) => (
              <li
                key={attempt.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
              >
                <span>
                  {learn.attempt(attempt.number)} · {describeAttempt(attempt)}
                </span>
                {attempt.status === "submitted" && (
                  <Link
                    href={`${path}/attempts/${attempt.id}/result`}
                    className={buttonVariants({ size: "sm", variant: "outline" })}
                  >
                    {learn.result}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
