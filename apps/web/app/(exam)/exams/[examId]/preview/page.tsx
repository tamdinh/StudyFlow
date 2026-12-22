import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ExamPreview } from "@/features/attempts/exam-preview";
import { findExam } from "@/features/exams/find-exam";
import { requireAdult } from "@/lib/auth/current-user";
import { getMessages } from "@/lib/i18n";
import { previewQuestions } from "@/services/exams";

export const metadata: Metadata = { title: getMessages().exams.preview };

export default async function PreviewExamPage({ params }: PageProps<"/exams/[examId]/preview">) {
  const { claims } = await requireAdult();
  const exam = await findExam(claims, (await params).examId);
  const questions = previewQuestions(exam);
  const closePath = `/exams/${exam.id}`;
  if (questions.length === 0) redirect(closePath);
  return <ExamPreview title={exam.title} questions={questions} closePath={closePath} />;
}
