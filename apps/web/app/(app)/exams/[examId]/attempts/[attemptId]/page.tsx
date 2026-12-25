import type { Metadata } from "next";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { findExam } from "@/features/exams/find-exam";
import { GradeForm } from "@/features/grading/grade-form";
import { GradedQuestions } from "@/features/grading/graded-questions";
import { NoteForm } from "@/features/grading/note-form";
import { ResultPaper } from "@/features/grading/result-paper";
import { requireAdult } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { getReview } from "@/services/attempts";

export const metadata: Metadata = { title: getMessages().results.title };

/** A student's work, for the author of the exam to check and grade. */
export default async function GradeAttemptPage({
  params,
}: PageProps<"/exams/[examId]/attempts/[attemptId]">) {
  const { examId, attemptId } = await params;
  const { claims } = await requireAdult();
  const exam = await findExam(claims, examId);
  const id = z.uuid().safeParse(attemptId);
  const review = id.success && (await getReview(getDatabase(), claims, id.data, "author"));
  if (!review || review.examId !== exam.id) notFound();
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <Link
        href={`/exams/${exam.id}`}
        className="flex min-h-11 items-center self-start font-bold text-primary underline underline-offset-4"
      >
        {review.settings.title}
      </Link>
      <ResultPaper
        review={review}
        isAuthor
        noteForm={
          review.result && <NoteForm attemptId={review.id} note={review.result.note ?? ""} />
        }
      >
        {review.questions && (
          <GradedQuestions
            questions={review.questions}
            renderForm={({ id, score, maxScore, comment }) => (
              // The key makes a new form once the grade has changed.
              <GradeForm
                key={`${id} ${score} ${comment}`}
                recordId={id}
                score={score}
                maxScore={maxScore}
                comment={comment}
              />
            )}
          />
        )}
      </ResultPaper>
    </div>
  );
}
