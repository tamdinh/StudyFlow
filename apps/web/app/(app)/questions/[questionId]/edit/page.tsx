import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { findQuestion } from "@/features/questions/find-question";
import { QuestionForm } from "@/features/questions/question-form";
import { requireAdult } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { getCurriculumTree } from "@/services/curriculum";
import { getStorage } from "@/services/files/storage";

const { questions: text } = getMessages();

export const metadata: Metadata = { title: text.editTitle };

export default async function EditQuestionPage({
  params,
}: PageProps<"/questions/[questionId]/edit">) {
  const { claims } = await requireAdult();
  const question = await findQuestion(claims, (await params).questionId);
  if (question.status === "archived") redirect(`/questions/${question.id}`);
  const curriculum = await getCurriculumTree(getDatabase(), claims);
  const { subjectId, gradeId, curriculumId, topicId, subtopicId } = question;
  return (
    <>
      <h1 className="text-3xl font-extrabold">
        {text.editTitle}: {text.types[question.type]}
      </h1>
      <QuestionForm
        questionId={question.id}
        initialDetails={{
          subjectId,
          gradeId,
          curriculumId,
          topicId,
          subtopicId,
          difficulty: question.difficulty,
          source: question.source ?? "",
          tags: question.tags.join(", "),
          score: question.score,
          estimatedSeconds: question.estimatedSeconds,
        }}
        initialBody={question.body}
        curriculum={curriculum}
        imagesAllowed={getStorage() !== null}
      />
    </>
  );
}
