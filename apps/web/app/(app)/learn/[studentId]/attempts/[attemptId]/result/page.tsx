import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { GradedQuestions } from "@/features/grading/graded-questions";
import { ScoreCard } from "@/features/grading/score-card";
import { requireLearner } from "@/features/students/find-student";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { getReview } from "@/services/attempts";

const { learn, results: text } = getMessages();

export const metadata: Metadata = { title: text.title };

export default async function ResultPage({
  params,
}: PageProps<"/learn/[studentId]/attempts/[attemptId]/result">) {
  const { studentId, attemptId } = await params;
  const { claims, student } = await requireLearner(studentId);
  const id = z.uuid().safeParse(attemptId);
  const review = id.success && (await getReview(getDatabase(), claims, id.data, "student"));
  // Still in progress, or not this student's.
  if (!review || review.studentId !== student.id) redirect(`/learn/${student.id}`);
  const { result, questions, settings } = review;
  return (
    <>
      <div className="flex flex-col gap-3">
        <Link
          href={`/learn/${student.id}/assignments/${review.assignmentId}`}
          className="self-start text-sm font-medium text-primary underline"
        >
          {settings.title}
        </Link>
        <h1 className="text-2xl font-semibold">{text.title}</h1>
      </div>
      <ScoreCard review={review} />
      {result && !settings.allowReview && <p className="text-muted-foreground">{text.noReview}</p>}
      {questions && <GradedQuestions questions={questions} />}
      <Link href={`/learn/${student.id}`} className="self-start text-primary underline">
        {learn.title(student.displayName)}
      </Link>
    </>
  );
}
