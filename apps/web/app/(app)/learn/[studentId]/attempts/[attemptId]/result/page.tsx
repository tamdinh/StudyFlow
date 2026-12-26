import type { Metadata } from "next";
import Link from "@/components/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { buttonVariants } from "@/components/ui/button";
import { GradedQuestions } from "@/features/grading/graded-questions";
import { ResultPaper } from "@/features/grading/result-paper";
import { requireLearner } from "@/features/students/find-student";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { listStudentAssignments } from "@/services/assignments";
import { getReview } from "@/services/attempts";

const { results: text } = getMessages();

export const metadata: Metadata = { title: text.title };

export default async function ResultPage({
  params,
}: PageProps<"/learn/[studentId]/attempts/[attemptId]/result">) {
  const { studentId, attemptId } = await params;
  const { claims, student } = await requireLearner(studentId);
  const id = z.uuid().safeParse(attemptId);
  const db = getDatabase();
  const review = id.success && (await getReview(db, claims, id.data, "student"));
  // Still in progress, or not this student's.
  if (!review || review.studentId !== student.id) redirect(`/learn/${student.id}`);
  const { result, questions, settings } = review;
  const assignments = await listStudentAssignments(db, claims, student.id);
  const assignment = assignments.find((own) => own.id === review.assignmentId);
  const assignmentPath = `/learn/${student.id}/assignments/${review.assignmentId}`;
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <Link
        href={`/learn/${student.id}`}
        className="flex min-h-11 items-center self-start font-bold text-primary underline underline-offset-4"
      >
        {text.toDesk}
      </Link>
      <ResultPaper review={review}>
        {result && !settings.allowReview && (
          <p className="text-muted-foreground">{text.noReview}</p>
        )}
        {questions && <GradedQuestions questions={questions} />}
        {assignment?.availability === "open" && (
          <Link href={assignmentPath} className={buttonVariants({ className: "self-center" })}>
            {text.redo}
          </Link>
        )}
      </ResultPaper>
    </div>
  );
}
