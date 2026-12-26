import type { Metadata } from "next";
import { ExamForm } from "@/features/exams/exam-form";
import { requireAdult } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { questionFiltersSchema } from "@/lib/question-schemas";
import { getCurriculumTree } from "@/services/curriculum";
import { listQuestions } from "@/services/questions";

const { exams: text } = getMessages();

export const metadata: Metadata = { title: text.create };

export default async function NewExamPage() {
  const { claims } = await requireAdult();
  const db = getDatabase();
  const [curriculum, recent] = await Promise.all([
    getCurriculumTree(db, claims),
    listQuestions(db, claims, questionFiltersSchema.parse({ status: "published" })),
  ]);
  // An exam is usually about the questions that were just written.
  const last = recent.questions[0];
  const chosen = <Item extends { id: string; name: string }>(items: Item[], name?: string) =>
    (items.find((item) => item.name === name) ?? items[0])!.id;
  return (
    <>
      <h1 className="text-2xl font-extrabold">{text.create}</h1>
      <ExamForm
        examId={null}
        isPublished={false}
        curriculum={curriculum}
        initialDetails={{
          title: "",
          description: "",
          subjectId: chosen(curriculum.subjects, last?.subject),
          gradeId: chosen(curriculum.grades, last?.grade),
          mode: "homework",
          durationMinutes: "",
          passingPercent: "",
          startsAt: "",
          endsAt: "",
          maxAttempts: "1",
          shuffleQuestions: false,
          shuffleOptions: true,
          resultRelease: "immediate",
          allowReview: true,
        }}
        initialSections={[{ title: "", questions: [] }]}
      />
    </>
  );
}
