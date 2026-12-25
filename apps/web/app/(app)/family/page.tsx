import type { Metadata } from "next";
import Link from "@/components/link";
import { ConfirmAction } from "@/components/confirm-action";
import { SubjectTile } from "@/components/subject-tile";
import { buttonVariants } from "@/components/ui/button";
import { giveExamAction } from "@/features/assignments/actions";
import { FamilyHeader } from "@/features/family/family-header";
import { NoChildren } from "@/features/family/no-children";
import { requireAdult } from "@/lib/auth/current-user";
import { formatDateTime } from "@/lib/dates";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { outOfTen } from "@/lib/marks";
import { listChildResults, type ChildResult } from "@/services/assignments";
import { listFamilyStudents } from "@/services/students";

const { assignments, family, learn, results } = getMessages();
const text = results.ofChildren;

export const metadata: Metadata = { title: family.title };

export default async function FamilyPage() {
  const { claims } = await requireAdult();
  const db = getDatabase();
  const [students, all] = await Promise.all([
    listFamilyStudents(db, claims),
    listChildResults(db, claims),
  ]);
  const children = students.sort((a, b) => a.displayName.localeCompare(b.displayName, "vi"));
  return (
    <>
      <FamilyHeader />
      {children.length === 0 ? (
        <NoChildren>
          <Link href="/students/new" className={buttonVariants({ className: "self-start" })}>
            {family.addChild}
          </Link>
        </NoChildren>
      ) : (
        <>
          <Waiting results={all} />
          {children.map(({ id, displayName }) => (
            <ChildSection
              key={id}
              studentId={id}
              name={displayName}
              results={all.filter((result) => result.studentId === id)}
            />
          ))}
        </>
      )}
    </>
  );
}

/** Every piece of work that still needs a mark from the parent, so that none is overlooked. */
function Waiting({ results }: { results: ChildResult[] }) {
  const waiting = results.flatMap(({ student, examId, title, attempts }) =>
    attempts
      .filter(({ score }) => score === null)
      .map((attempt) => ({ student, examId, title, attempt })),
  );
  if (waiting.length === 0) return null;
  return (
    <section aria-labelledby="waiting" className="flex flex-col gap-3">
      <h2 id="waiting" className="text-xl font-bold">
        {text.waiting(waiting.length)}
      </h2>
      <ul className="divide-y divide-line rounded-lg border bg-card">
        {waiting.map(({ student, examId, title, attempt }) => (
          <li
            key={attempt.id}
            aria-label={`${student}: ${title}`}
            className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3"
          >
            <div className="min-w-48 flex-1">
              <p className="font-semibold wrap-anywhere">{title}</p>
              <p className="text-sm text-muted-foreground wrap-anywhere">
                {student} · {text.submitted(formatDateTime(attempt.submittedAt))}
              </p>
            </div>
            <AttemptLink examId={examId} attempt={attempt} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function ChildSection({
  studentId,
  name,
  results,
}: {
  studentId: string;
  name: string;
  results: ChildResult[];
}) {
  return (
    <section aria-label={name} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold wrap-anywhere">{name}</h2>
        <Link
          href={`/learn/${studentId}`}
          className={buttonVariants({ size: "sm", variant: "outline" })}
        >
          {family.openLearn}
        </Link>
      </div>
      {results.length === 0 ? (
        <div className="rounded-lg border bg-card px-5 py-4">
          <p className="font-semibold">{text.none}</p>
          <p className="text-sm text-muted-foreground">{text.noneHint}</p>
        </div>
      ) : (
        <ul className="divide-y divide-line rounded-lg border bg-card">
          {results.map((result) => (
            <ExamResult key={result.examId} result={result} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** How one child did on one exam, every time they handed it in. */
function ExamResult({ result }: { result: ChildResult }) {
  const { studentId, student, examId, title, subject, attempts, retake } = result;
  const last = attempts[0]!;
  const isRepeated = last.number > 1;
  return (
    <li aria-label={title} className="flex flex-col gap-2 px-5 py-4">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <SubjectTile subject={subject} />
        <div className="min-w-48 flex-1">
          <p className="font-semibold wrap-anywhere">{title}</p>
          <p className="text-sm text-muted-foreground">
            {isRepeated
              ? text.taken(last.number)
              : text.submitted(formatDateTime(last.submittedAt))}
          </p>
        </div>
        <Mark attempt={last} large />
        {!isRepeated && <AttemptLink examId={examId} attempt={last} />}
        {retake === "open" && <span className="text-sm text-muted-foreground">{text.open}</span>}
        {retake === "give" && (
          <div>
            <ConfirmAction
              size="sm"
              variant="default"
              trigger={{ variant: "outline" }}
              label={text.again}
              title={text.againTitle(student)}
              hint={text.againHint}
              action={giveExamAction.bind(null, examId, studentId)}
            />
          </div>
        )}
      </div>
      {isRepeated && (
        <ol reversed className="flex flex-col divide-y divide-line border-t border-line">
          {attempts.map((attempt) => (
            <li
              key={attempt.id}
              value={attempt.number}
              className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2"
            >
              <span className="min-w-48 flex-1 text-sm">
                {learn.attempt(attempt.number)} ·{" "}
                {text.submitted(formatDateTime(attempt.submittedAt))}
              </span>
              <Mark attempt={attempt} />
              <AttemptLink examId={examId} attempt={attempt} />
            </li>
          ))}
        </ol>
      )}
    </li>
  );
}

function Mark({ attempt, large }: { attempt: ChildResult["attempts"][number]; large?: boolean }) {
  if (attempt.score === null) {
    return (
      <span className="rounded-sm bg-warning px-2.5 py-1 text-sm font-semibold text-warning-foreground">
        {assignments.waitingShort}
      </span>
    );
  }
  return (
    <span className="flex items-baseline gap-2">
      <span className={`font-hand leading-none text-pen ${large ? "text-4xl" : "text-2xl"}`}>
        {outOfTen(attempt.score, attempt.maxScore)}
      </span>
      <span>{text.points}</span>
    </span>
  );
}

function AttemptLink({
  examId,
  attempt,
}: {
  examId: string;
  attempt: ChildResult["attempts"][number];
}) {
  return (
    <Link
      href={`/exams/${examId}/attempts/${attempt.id}`}
      className={buttonVariants({ variant: "outline", size: "sm" })}
    >
      {attempt.score === null ? text.grade : text.attempt}
    </Link>
  );
}
