import { questionTypes } from "@studyflow/question-schema";
import type { Metadata } from "next";
import Link from "@/components/link";
import { z } from "zod";
import { QuestionForm } from "@/features/questions/question-form";
import { startingBody } from "@/features/questions/starting-body";
import { requireAdult } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { getCurriculumTree } from "@/services/curriculum";
import { getStorage } from "@/services/files/storage";
import { listQuestions } from "@/services/questions";
import { questionFiltersSchema } from "@/lib/question-schemas";

const { questions: text } = getMessages();

export const metadata: Metadata = { title: text.create };

export default async function NewQuestionPage({ searchParams }: PageProps<"/questions/new">) {
  const { claims } = await requireAdult();
  const type = z.enum(questionTypes).safeParse((await searchParams).type);
  if (!type.success) {
    return (
      <>
        <h1 className="text-3xl font-extrabold">{text.chooseType}</h1>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {questionTypes.map((option) => (
            <li key={option}>
              <Link
                href={`/questions/new?type=${option}`}
                className="flex h-full flex-col gap-1 rounded-lg border bg-card p-5 hover:border-ring hover:bg-accent/50"
              >
                <span className="font-semibold">{text.types[option]}</span>
                <span className="text-sm text-muted-foreground">{text.typeHints[option]}</span>
              </Link>
            </li>
          ))}
        </ul>
      </>
    );
  }

  const db = getDatabase();
  const [curriculum, recent] = await Promise.all([
    getCurriculumTree(db, claims),
    listQuestions(db, claims, questionFiltersSchema.parse({})),
  ]);
  // People write several questions in a row about the same thing.
  const last = recent.questions[0];
  const chosen = <Item extends { id: string; name: string }>(items: Item[], name?: string) =>
    (items.find((item) => item.name === name) ?? items[0])!.id;
  return (
    <>
      <h1 className="text-3xl font-extrabold">
        {text.create}: {text.types[type.data]}
      </h1>
      <QuestionForm
        questionId={null}
        initialDetails={{
          subjectId: chosen(curriculum.subjects, last?.subject),
          gradeId: chosen(curriculum.grades, last?.grade),
          curriculumId: null,
          topicId: null,
          subtopicId: null,
          difficulty: "medium",
          source: "",
          tags: "",
          score: 1,
          estimatedSeconds: null,
        }}
        initialBody={startingBody(type.data)}
        curriculum={curriculum}
        imagesAllowed={getStorage() !== null}
      />
    </>
  );
}
