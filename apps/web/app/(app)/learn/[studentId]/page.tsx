import type { Metadata } from "next";
import Link from "@/components/link";
import { Mascot } from "@/components/brand/mascot";
import { ConfirmAction } from "@/components/confirm-action";
import { SubjectTile } from "@/components/subject-tile";
import { buttonVariants } from "@/components/ui/button";
import { assignmentFacts, describeAttempt } from "@/features/attempts/describe";
import { handOverAction } from "@/features/student-mode/actions";
import { requireLearner } from "@/features/students/find-student";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { outOfTen } from "@/lib/marks";
import { listStudentAssignments, type StudentAssignment } from "@/services/assignments";

const { learn, nav, studentMode: modeText, students } = getMessages();

export const metadata: Metadata = { title: nav.learn };

const isInProgress = ({ attempts }: StudentAssignment) =>
  attempts.some(({ status }) => status === "in_progress");

const isPending = (assignment: StudentAssignment) =>
  isInProgress(assignment) ||
  (assignment.attempts.length === 0 &&
    (assignment.availability === "open" || assignment.availability === "notYet"));

/** The student's own page. A child without a login uses it from a parent's account. */
export default async function StudentPage({ params }: PageProps<"/learn/[studentId]">) {
  const { claims, student, isTheStudent } = await requireLearner((await params).studentId);
  const assignments = await listStudentAssignments(getDatabase(), claims, student.id);
  const pending = assignments.filter(isPending);
  // The one that was begun, or else one that can be begun now.
  const today =
    pending.find(isInProgress) ?? pending.find(({ availability }) => availability === "open");
  const waiting = pending.filter((assignment) => assignment !== today);
  const done = assignments.filter((assignment) => !isPending(assignment));
  const path = (assignment: StudentAssignment) =>
    `/learn/${student.id}/assignments/${assignment.id}`;
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-9">
      {!isTheStudent && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-5 py-4">
          <p>{learn.managed}</p>
          <div className="flex flex-wrap gap-3">
            <ConfirmAction
              size="sm"
              variant="default"
              trigger={{ variant: "default" }}
              label={modeText.handOver}
              title={modeText.handOverTitle(student.displayName)}
              hint={modeText.handOverHint}
              action={handOverAction.bind(null, student.id)}
            />
            <Link href="/family" className={buttonVariants({ size: "sm", variant: "outline" })}>
              {learn.back}
            </Link>
          </div>
        </div>
      )}
      <div>
        <h1 className="text-4xl font-extrabold wrap-anywhere">
          {learn.greeting(student.displayName)}
        </h1>
        {student.gradeLevel && (
          <p className="text-muted-foreground">{students.grade(student.gradeLevel)}</p>
        )}
      </div>

      {today && (
        <section
          aria-labelledby="today"
          className="flex flex-wrap items-center justify-between gap-6 rounded-xl bg-sun p-6 sm:p-10"
        >
          <Mascot className="w-24 sm:w-28" />
          <div className="flex min-w-0 flex-1 basis-60 flex-col gap-1">
            <p id="today" className="font-bold">
              {isInProgress(today) ? learn.unfinished : learn.today}
            </p>
            <h2 className="text-2xl font-extrabold wrap-anywhere">{today.title}</h2>
            <p>{assignmentFacts(today).join(" · ")}</p>
          </div>
          <Link
            href={path(today)}
            aria-label={`${isInProgress(today) ? learn.continue : learn.start}: ${today.title}`}
            className={buttonVariants({ size: "lg", className: "max-sm:w-full" })}
          >
            {isInProgress(today) ? learn.continue : learn.start}
          </Link>
        </section>
      )}

      <section aria-labelledby="pending" className="flex flex-col gap-4">
        <h2 id="pending" className="text-2xl font-bold">
          {learn.pending}
        </h2>
        {waiting.length === 0 ? (
          <p className="rounded-lg border bg-card px-5 py-4 text-muted-foreground">
            {today ? learn.noOtherPending : learn.noPending}
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {waiting.map((assignment) => (
              <li
                key={assignment.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-lg border bg-card px-5 py-4"
              >
                <div className="flex min-w-0 items-center gap-4">
                  <SubjectTile subject={assignment.subject} />
                  <div className="min-w-0">
                    <p className="font-bold wrap-anywhere">{assignment.title}</p>
                    <p className="text-muted-foreground">
                      {assignmentFacts(assignment).join(" · ")}
                    </p>
                  </div>
                </div>
                <Link
                  href={path(assignment)}
                  aria-label={`${learn.open}: ${assignment.title}`}
                  className={buttonVariants({ size: "sm", variant: "outline" })}
                >
                  {learn.open}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="done" className="flex flex-col gap-4">
        <h2 id="done" className="text-2xl font-bold">
          {learn.done}
        </h2>
        {done.length === 0 ? (
          <p className="rounded-lg border bg-card px-5 py-4 text-muted-foreground">
            {learn.noDone}
          </p>
        ) : (
          <ul className="grid gap-5 md:grid-cols-2">
            {done.map((assignment) => (
              <DoneCard key={assignment.id} assignment={assignment} path={path(assignment)} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function DoneCard({ assignment, path }: { assignment: StudentAssignment; path: string }) {
  const last = assignment.attempts.at(-1);
  const result = last?.result;
  return (
    <li className="flex items-center gap-5 rounded-xl border bg-card px-5 py-4">
      {result && result.score !== null ? (
        <p className="min-w-16 shrink-0 text-center font-hand text-6xl leading-none text-pen">
          {outOfTen(result.score, result.maxScore)}
        </p>
      ) : (
        <SubjectTile subject={assignment.subject} />
      )}
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
        <p className="font-bold wrap-anywhere">{assignment.title}</p>
        {result?.note ? (
          <p className="font-hand text-xl leading-snug text-pen wrap-anywhere">{result.note}</p>
        ) : (
          <p className="text-muted-foreground">{last ? describeAttempt(last) : learn.missed}</p>
        )}
        <Link
          href={path}
          aria-label={`${learn.open}: ${assignment.title}`}
          className="flex min-h-11 items-center font-semibold text-primary underline underline-offset-4"
        >
          {learn.open}
        </Link>
      </div>
    </li>
  );
}
