import type { Metadata } from "next";
import Link from "next/link";
import { ConfirmAction } from "@/components/confirm-action";
import { buttonVariants } from "@/components/ui/button";
import { assignmentFacts, describeAttempt } from "@/features/attempts/describe";
import { handOverAction } from "@/features/student-mode/actions";
import { requireLearner } from "@/features/students/find-student";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { listStudentAssignments, type StudentAssignment } from "@/services/assignments";

const { learn, nav, studentMode: modeText, students } = getMessages();

export const metadata: Metadata = { title: nav.learn };

/** The student's own page. A child without a login uses it from a parent's account. */
export default async function StudentPage({ params }: PageProps<"/learn/[studentId]">) {
  const { claims, student, isTheStudent } = await requireLearner((await params).studentId);
  const assignments = await listStudentAssignments(getDatabase(), claims, student.id);
  const isPending = ({ attempts, availability }: StudentAssignment) =>
    attempts.some(({ status }) => status === "in_progress") ||
    (attempts.length === 0 && (availability === "open" || availability === "notYet"));
  return (
    <>
      {!isTheStudent && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-accent px-4 py-3 text-accent-foreground">
          <p className="text-sm">{learn.managed}</p>
          <div className="flex flex-wrap gap-3">
            <ConfirmAction
              size="sm"
              variant="default"
              label={modeText.handOver}
              title={modeText.handOverTitle(student.displayName)}
              hint={modeText.handOverHint}
              action={handOverAction.bind(null, student.id)}
            />
            <Link href="/dashboard" className={buttonVariants({ size: "sm", variant: "outline" })}>
              {learn.back}
            </Link>
          </div>
        </div>
      )}
      <div>
        <h1 className="text-2xl font-semibold wrap-anywhere">{learn.title(student.displayName)}</h1>
        <p className="mt-1 text-muted-foreground">
          {student.gradeLevel ? students.grade(student.gradeLevel) : students.noGrade}
        </p>
      </div>
      <AssignmentList
        id="pending"
        title={learn.pending}
        empty={learn.noPending}
        studentId={student.id}
        assignments={assignments.filter(isPending)}
      />
      <AssignmentList
        id="done"
        title={learn.done}
        empty={learn.noDone}
        studentId={student.id}
        assignments={assignments.filter((assignment) => !isPending(assignment))}
      />
    </>
  );
}

function AssignmentList({
  id,
  title,
  empty,
  studentId,
  assignments,
}: {
  id: string;
  title: string;
  empty: string;
  studentId: string;
  assignments: StudentAssignment[];
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      {assignments.length === 0 ? (
        <p className="rounded-lg border border-dashed bg-card p-6 text-muted-foreground">{empty}</p>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {assignments.map((assignment) => {
            const last = assignment.attempts.at(-1);
            return (
              <li
                key={assignment.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="font-medium wrap-anywhere">{assignment.title}</p>
                  <p className="text-sm text-muted-foreground">
                    {last ? describeAttempt(last) : assignmentFacts(assignment).join(" · ")}
                  </p>
                </div>
                <Link
                  href={`/learn/${studentId}/assignments/${assignment.id}`}
                  aria-label={`${learn.open}: ${assignment.title}`}
                  className={buttonVariants({ size: "sm", variant: "outline" })}
                >
                  {learn.open}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
