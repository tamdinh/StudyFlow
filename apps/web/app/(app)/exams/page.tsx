import { Upload } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { ExamLibrary, type LibraryRow, type LibraryState } from "@/features/exams/exam-library";
import { requireAdult } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { outOfTen } from "@/lib/marks";
import { listSubmittedAttempts, type SubmittedAttempt } from "@/services/assignments";
import { listExams, type ExamSummary } from "@/services/exams";
import { listImports, type ImportSummary } from "@/services/imports";
import { listFamilyStudents } from "@/services/students";

const { exams: text } = getMessages();

export const metadata: Metadata = { title: text.title };

/** What an exam waits for, the most pressing first. */
function stateOf(
  exam: ExamSummary,
  source: ImportSummary | undefined,
  attempt: SubmittedAttempt | undefined,
): LibraryState {
  if (source && source.pending > 0) {
    return { kind: "check", count: source.pending, href: `/imports/${source.id}` };
  }
  if (attempt) {
    const href = `/exams/${exam.id}/attempts/${attempt.id}`;
    return attempt.score === null
      ? { kind: "waiting", count: exam.ungradedCount, href }
      : { kind: "done", score: outOfTen(attempt.score, attempt.maxScore), href };
  }
  if (exam.assignmentCount > 0) return { kind: "given" };
  return { kind: exam.questionCount > 0 ? "ready" : "draft" };
}

export default async function ExamsPage({ searchParams }: PageProps<"/exams">) {
  const { claims } = await requireAdult();
  const archived = (await searchParams).view === "archived";
  const db = getDatabase();
  const [exams, imports, attempts, students] = await Promise.all([
    listExams(db, claims, { archived }),
    listImports(db, claims),
    listSubmittedAttempts(db, claims),
    listFamilyStudents(db, claims),
  ]);

  const examRows = exams.map((exam): LibraryRow => {
    const source = imports.find(({ examId }) => examId === exam.id);
    return {
      id: exam.id,
      kind: "exam",
      title: exam.title,
      details: [exam.grade, source?.fileName].filter(Boolean).join(" · "),
      subject: exam.subject,
      questionCount: exam.questionCount + (source?.pending ?? 0),
      state: stateOf(
        exam,
        source,
        attempts.find(({ examId }) => examId === exam.id),
      ),
      isAssigned: exam.assignmentCount > 0,
      isArchived: archived,
    };
  });
  // Documents without an exam: on their way, failed, or with questions to look at.
  const documentRows = archived
    ? []
    : imports
        .filter(({ examId, status, pending }) => !examId && (status !== "ready" || pending > 0))
        .map(({ id, fileName, status, pending }): LibraryRow => {
          const state: LibraryState =
            status === "ready"
              ? { kind: "check", count: pending, href: `/imports/${id}` }
              : { kind: status === "failed" ? "unreadable" : "reading" };
          return {
            id,
            kind: "document",
            title: fileName,
            details: "",
            subject: null,
            questionCount: status === "ready" ? pending : null,
            state,
            isAssigned: false,
            isArchived: false,
          };
        });
  const rows = [...documentRows, ...examRows];

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-extrabold">{text.title}</h1>
        <div className="flex flex-wrap gap-3">
          <Link
            href={archived ? "/exams" : "/exams?view=archived"}
            className={buttonVariants({ variant: "ghost" })}
          >
            {archived ? text.showCurrent : text.showArchived}
          </Link>
          <Link href="/exams/new" className={buttonVariants({ variant: "outline" })}>
            {text.create}
          </Link>
          <Link href="/imports" className={buttonVariants()}>
            <Upload aria-hidden className="size-5" />
            {text.library.upload}
          </Link>
        </div>
      </div>
      {!archived && students.length === 0 && rows.length > 0 && (
        <Link href="/students/new" className="self-start font-semibold text-primary underline">
          {text.library.noChild}
        </Link>
      )}
      {rows.length === 0 ? (
        <div className="rounded-lg border bg-card p-8 text-center">
          <p className="font-semibold">{archived ? text.noneArchived : text.none}</p>
          {!archived && <p className="mt-1 text-muted-foreground">{text.noneHint}</p>}
        </div>
      ) : (
        <ExamLibrary
          key={String(archived)}
          rows={rows}
          students={students.map(({ id, displayName }) => ({ id, displayName }))}
        />
      )}
    </>
  );
}
