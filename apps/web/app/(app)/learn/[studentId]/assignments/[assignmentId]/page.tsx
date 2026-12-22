import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { assignmentFacts, describeAttempt } from "@/features/attempts/describe";
import { StartExam } from "@/features/attempts/start-exam";
import { requireLearner } from "@/features/students/find-student";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { listStudentAssignments } from "@/services/assignments";

const { attempt: text, learn } = getMessages();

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
    <>
      <div className="flex flex-col gap-3">
        <Link href={path} className="self-start text-sm font-medium text-primary underline">
          {learn.title(student.displayName)}
        </Link>
        <h1 className="text-2xl font-semibold wrap-anywhere">{assignment.title}</h1>
        <p className="text-muted-foreground">
          {[...assignmentFacts(assignment), learn.attempts(attempts.length, maxAttempts)].join(
            " · ",
          )}
        </p>
        {assignment.description && (
          <p className="whitespace-pre-wrap wrap-anywhere">{assignment.description}</p>
        )}
      </div>
      {isInProgress || availability === "open" ? (
        <section className="flex flex-col gap-3 rounded-lg border bg-card p-5">
          {!isInProgress && durationMinutes !== null && <p>{text.startNotice(durationMinutes)}</p>}
          {!isTheStudent && <p className="text-sm text-muted-foreground">{text.startOnParent}</p>}
          <StartExam
            studentId={student.id}
            assignmentId={assignment.id}
            label={isInProgress ? learn.continue : text.start}
          />
        </section>
      ) : (
        <Alert>{text.refused[availability]}</Alert>
      )}
      {attempts.length > 0 && (
        <section aria-labelledby="attempts" className="flex flex-col gap-4">
          <h2 id="attempts" className="text-lg font-semibold">
            {learn.done}
          </h2>
          <ul className="divide-y rounded-lg border bg-card">
            {attempts.map((attempt) => (
              <li
                key={attempt.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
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
    </>
  );
}
