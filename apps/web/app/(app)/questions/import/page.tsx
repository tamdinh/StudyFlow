import type { Metadata } from "next";
import { ImportForm } from "@/features/questions/import-form";
import { requireAdult } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { getCurriculumTree } from "@/services/curriculum";

const { importQuestions: text } = getMessages();

export const metadata: Metadata = { title: text.title };

export default async function ImportQuestionsPage() {
  const { claims } = await requireAdult();
  const curriculum = await getCurriculumTree(getDatabase(), claims);
  return (
    <>
      <h1 className="text-3xl font-extrabold">{text.title}</h1>
      <ImportForm
        curriculum={curriculum}
        initialPlacement={{
          subjectId: curriculum.subjects[0]!.id,
          gradeId: curriculum.grades[0]!.id,
          curriculumId: null,
          topicId: null,
          subtopicId: null,
        }}
      />
    </>
  );
}
