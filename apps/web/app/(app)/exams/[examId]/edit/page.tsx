import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ExamForm } from "@/features/exams/exam-form";
import { findExam } from "@/features/exams/find-exam";
import { requireAdult } from "@/lib/auth/current-user";
import { toLocalInput } from "@/lib/dates";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { getCurriculumTree } from "@/services/curriculum";

const { exams: text } = getMessages();

export const metadata: Metadata = { title: text.editTitle };

const toText = (value: number | null) => (value === null ? "" : String(value));

export default async function EditExamPage({ params }: PageProps<"/exams/[examId]/edit">) {
  const { claims } = await requireAdult();
  const exam = await findExam(claims, (await params).examId);
  if (exam.status === "archived") notFound();
  const curriculum = await getCurriculumTree(getDatabase(), claims);
  const sections = exam.sections.map(({ title, questions }) => ({
    title: title ?? "",
    questions: questions.map(({ id, type, excerpt, score, points }) => ({
      id,
      type,
      excerpt,
      score,
      points,
    })),
  }));
  return (
    <>
      <h1 className="text-3xl font-extrabold">{text.editTitle}</h1>
      <ExamForm
        examId={exam.id}
        isPublished={exam.status === "published"}
        isOfficial={exam.isOfficial}
        curriculum={curriculum}
        initialDetails={{
          title: exam.title,
          description: exam.description ?? "",
          subjectId: exam.subjectId,
          gradeId: exam.gradeId,
          mode: exam.mode,
          durationMinutes: toText(exam.durationMinutes),
          passingPercent: toText(exam.passingPercent),
          startsAt: toLocalInput(exam.startsAt),
          endsAt: toLocalInput(exam.endsAt),
          maxAttempts: toText(exam.maxAttempts),
          shuffleQuestions: exam.shuffleQuestions,
          shuffleOptions: exam.shuffleOptions,
          resultRelease: exam.resultRelease,
          allowReview: exam.allowReview,
        }}
        initialSections={sections.length > 0 ? sections : [{ title: "", questions: [] }]}
      />
    </>
  );
}
