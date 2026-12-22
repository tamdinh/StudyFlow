import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { findExam } from "@/features/exams/find-exam";
import { GradeForm } from "@/features/grading/grade-form";
import { GradedQuestions } from "@/features/grading/graded-questions";
import { ScoreCard } from "@/features/grading/score-card";
import { requireAdult } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { getReview } from "@/services/attempts";

const { results: text } = getMessages();

export const metadata: Metadata = { title: text.title };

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
    <>
      <div className="flex flex-col gap-3">
        <Link
          href={`/exams/${exam.id}`}
          className="self-start text-sm font-medium text-primary underline"
        >
          {review.settings.title}
        </Link>
        <h1 className="text-2xl font-semibold wrap-anywhere">{text.of(review.student)}</h1>
      </div>
      <ScoreCard review={review} isAuthor />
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
    </>
  );
}
