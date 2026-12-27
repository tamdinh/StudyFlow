import { BackLink } from "@/components/back-link";
import type { Metadata } from "next";
import Link from "@/components/link";
import { ConfirmAction } from "@/components/confirm-action";
import { Excerpt } from "@/components/question/excerpt";
import { StatusBadge } from "@/components/question/status-badge";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { releaseResultsAction, withdrawAssignmentAction } from "@/features/assignments/actions";
import { AssignForm } from "@/features/assignments/assign-form";
import { describeAttempt } from "@/features/attempts/describe";
import { ExamActions } from "@/features/exams/exam-actions";
import { findExam } from "@/features/exams/find-exam";
import { ExamSourceNote } from "@/features/imports/exam-source-note";
import { requireAdult } from "@/lib/auth/current-user";
import { formatDateTime } from "@/lib/dates";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { answerSheetPath } from "@/lib/import-schemas";
import { listExamAssignments, type ExamAssignment } from "@/services/assignments";
import { pointsOf } from "@/services/exams";
import { getExamSource } from "@/services/imports";
import { listFamilyStudents } from "@/services/students";

const { assignments: assignmentText, exams: text, learn, questions: questionText } = getMessages();

export const metadata: Metadata = { title: text.title };

export default async function ExamPage({ params }: PageProps<"/exams/[examId]">) {
  const { claims } = await requireAdult();
  const exam = await findExam(claims, (await params).examId);
  const db = getDatabase();
  const [assignments, students, source] = await Promise.all([
    listExamAssignments(db, claims, exam.id),
    listFamilyStudents(db, claims),
    getExamSource(db, claims, exam.id),
  ]);
  // While it is a draft, or while an official paper still misses questions of its document.
  const isUnfinished =
    source !== null && (exam.status === "draft" || (exam.isOfficial && source.pending > 0));
  const questions = exam.sections.flatMap((section) => section.questions);
  const numberOf = (id: string) => questions.findIndex((question) => question.id === id) + 1;
  const isKeptBack = assignments.some(({ attempts }) =>
    attempts.some(({ status, isReleased }) => status === "submitted" && !isReleased),
  );
  const time = (date: Date | null) => (date ? formatDateTime(date) : text.noLimit);
  const facts: [string, string][] = [
    [text.fields.mode, text.modes[exam.mode]],
    [questionText.fields.subject, `${exam.subject} · ${exam.grade}`],
    [
      text.fields.duration,
      exam.durationMinutes === null ? text.noLimit : String(exam.durationMinutes),
    ],
    [text.fields.startsAt, time(exam.startsAt)],
    [text.fields.endsAt, time(exam.endsAt)],
    [text.fields.maxAttempts, exam.maxAttempts === null ? text.noLimit : String(exam.maxAttempts)],
    ...(exam.passingPercent === null
      ? []
      : [[text.fields.passing, `${exam.passingPercent}%`] satisfies [string, string]]),
    [text.fields.release, text.fields.releases[exam.resultRelease]],
    [text.fields.allowReview, exam.allowReview ? text.on : text.off],
    [text.fields.shuffleQuestions, exam.shuffleQuestions ? text.on : text.off],
    [text.fields.shuffleOptions, exam.shuffleOptions ? text.on : text.off],
  ];
  return (
    <>
      <div className="flex flex-col gap-3">
        <BackLink href="/exams">{text.title}</BackLink>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-extrabold wrap-anywhere">{exam.title}</h1>
          <StatusBadge status={exam.status} />
          {exam.isOfficial && (
            <span className="rounded-full border border-primary px-2.5 py-0.5 text-xs font-semibold text-primary">
              {text.official.badge}
            </span>
          )}
        </div>
        {exam.description && (
          <p className="whitespace-pre-wrap text-muted-foreground wrap-anywhere">
            {exam.description}
          </p>
        )}
      </div>
      {isUnfinished && <ExamSourceNote source={source} />}
      {source && !isUnfinished && (
        <div className="flex flex-wrap gap-3">
          <Link
            href={`/imports/${source.importId}`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            {getMessages().imports.compare}
          </Link>
          <Link
            href={answerSheetPath(source.importId)}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            {getMessages().imports.sheet.open}
          </Link>
        </div>
      )}
      {exam.isOfficial && <Alert>{text.official.locked}</Alert>}
      <ExamActions
        examId={exam.id}
        status={exam.status}
        isAssigned={assignments.length > 0}
        isOfficial={exam.isOfficial}
        canBeOfficial={source !== null || exam.isOfficial}
      />

      <section aria-labelledby="assignments" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="assignments" className="text-lg font-bold">
            {assignmentText.title}
          </h2>
          {isKeptBack && (
            <ConfirmAction
              variant="default"
              label={assignmentText.release}
              title={assignmentText.releaseTitle}
              hint={assignmentText.releaseHint}
              action={releaseResultsAction.bind(null, exam.id)}
            />
          )}
        </div>
        {assignments.length === 0 ? (
          <p className="text-muted-foreground">{assignmentText.none}</p>
        ) : (
          <ul className="divide-y rounded-lg border bg-card">
            {assignments.map((assignment) => (
              <AssignmentRow key={assignment.id} examId={exam.id} assignment={assignment} />
            ))}
          </ul>
        )}
        {exam.status === "draft" && (
          <p className="text-muted-foreground">{assignmentText.publishFirst}</p>
        )}
        {exam.status === "published" &&
          (students.length === 0 ? (
            <p className="text-muted-foreground">{assignmentText.noStudents}</p>
          ) : (
            <AssignForm
              examId={exam.id}
              students={students.map(({ id, displayName }) => ({ id, displayName }))}
            />
          ))}
      </section>

      <div className="grid items-start gap-8 lg:grid-cols-[1fr_20rem]">
        <section aria-labelledby="questions" className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 id="questions" className="text-lg font-bold">
              {text.questions}
            </h2>
            <p className="text-sm text-muted-foreground">
              {text.questionCount(questions.length)} · {text.totalScore(exam.totalScore)}
            </p>
          </div>
          {exam.sections.map((section, index) => (
            <div key={index} className="flex flex-col gap-2">
              {exam.sections.length > 1 && (
                <h3 className="font-medium">{section.title ?? text.section(index + 1)}</h3>
              )}
              {section.questions.length === 0 ? (
                <p className="text-muted-foreground">{text.emptySection}</p>
              ) : (
                <ol className="divide-y rounded-lg border bg-card">
                  {section.questions.map((question) => (
                    <li key={question.id} className="px-4 py-3">
                      <Link href={`/questions/${question.id}`} className="hover:text-primary">
                        <span className="line-clamp-2 wrap-anywhere">
                          <span className="font-medium">{numberOf(question.id)}.</span>{" "}
                          <Excerpt parts={question.excerpt} />
                        </span>
                      </Link>
                      <span className="text-sm text-muted-foreground">
                        {questionText.types[question.type]} ·{" "}
                        {questionText.points(pointsOf(question))}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          ))}
        </section>
        <section aria-labelledby="settings" className="rounded-lg border bg-card p-5">
          <h2 id="settings" className="mb-3 font-semibold">
            {text.settings}
          </h2>
          <dl className="flex flex-col divide-y divide-line text-sm">
            {facts.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4 py-2 first:pt-0 last:pb-0">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="text-right font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </>
  );
}

function AssignmentRow({ examId, assignment }: { examId: string; assignment: ExamAssignment }) {
  const { id, student, dueAt, attempts } = assignment;
  return (
    <li aria-label={student} className="flex flex-col gap-2 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="wrap-anywhere">
          <span className="font-medium">{student}</span>
          <span className="text-sm text-muted-foreground">
            {" · "}
            {dueAt ? assignmentText.due(formatDateTime(dueAt)) : assignmentText.noDue}
            {attempts.length === 0 && ` · ${assignmentText.notStarted}`}
          </span>
        </span>
        {attempts.length === 0 && (
          <ConfirmAction
            size="sm"
            label={assignmentText.withdraw}
            title={assignmentText.withdrawTitle(student)}
            hint={assignmentText.withdrawHint}
            action={withdrawAssignmentAction.bind(null, id)}
          />
        )}
      </div>
      {attempts.length > 0 && (
        <ul className="flex flex-col gap-2">
          {attempts.map((attempt) => (
            <li key={attempt.id} className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm">
                {learn.attempt(attempt.number)} · {describeAttempt(attempt)}
              </span>
              {attempt.status === "submitted" && (
                <Link
                  href={`/exams/${examId}/attempts/${attempt.id}`}
                  className={buttonVariants({ size: "sm", variant: "outline" })}
                >
                  {assignmentText.openAttempt}
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
