import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";
import { QuestionSourceWorkspace } from "@/features/imports/question-source";
import { findQuestion } from "@/features/questions/find-question";
import { QuestionForm } from "@/features/questions/question-form";
import { requireAdult } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { getCurriculumTree } from "@/services/curriculum";
import { getStorage } from "@/services/files/storage";
import { getQuestionSource } from "@/services/imports";

const { questions: text } = getMessages();

export const metadata: Metadata = { title: text.editTitle };

const viewSchema = z.object({ from: z.literal("import").optional().catch(undefined) });

export default async function EditQuestionPage({
  params,
  searchParams,
}: PageProps<"/questions/[questionId]/edit">) {
  const { claims } = await requireAdult();
  const question = await findQuestion(claims, (await params).questionId);
  if (question.status === "archived") redirect(`/questions/${question.id}`);
  const db = getDatabase();
  const [curriculum, source] = await Promise.all([
    getCurriculumTree(db, claims),
    getQuestionSource(db, claims, question.id),
  ]);
  const { from } = viewSchema.parse(await searchParams);
  const { subjectId, gradeId, curriculumId, topicId, subtopicId } = question;
  const form = (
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
      returnTo={from && source ? `/imports/${source.importId}#${source.foundId}` : undefined}
    />
  );
  return (
    <>
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-extrabold">
          {text.editTitle}: {text.types[question.type]}
        </h1>
        {question.publishedVersion !== null && (
          <p className="text-muted-foreground">{text.publishToApply}</p>
        )}
      </div>
      {source ? <QuestionSourceWorkspace source={source}>{form}</QuestionSourceWorkspace> : form}
    </>
  );
}
