import { questionTypes } from "@studyflow/question-schema";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { findImport } from "@/features/imports/find-import";
import { FoundQuestionForm } from "@/features/imports/found-question-form";
import { SourcePage } from "@/features/imports/source-page";
import { TypePicker } from "@/features/imports/type-picker";
import { requireAdult } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { getCurriculumTree } from "@/services/curriculum";
import { getStorage } from "@/services/files/storage";
import { getFoundQuestion } from "@/services/imports";

const { imports: text, questions } = getMessages();

export const metadata: Metadata = { title: text.editTitle };

const viewSchema = z.object({ type: z.enum(questionTypes).optional().catch(undefined) });

export default async function EditFoundQuestionPage({
  params,
  searchParams,
}: PageProps<"/imports/[importId]/questions/[foundId]">) {
  const { claims } = await requireAdult();
  const { importId, foundId } = await params;
  const { type } = viewSchema.parse(await searchParams);
  const document = await findImport(claims, importId);
  const id = z.uuid().safeParse(foundId);
  if (!id.success) notFound();
  const db = getDatabase();
  const [question, curriculum] = await Promise.all([
    getFoundQuestion(db, claims, document.id, id.data, type),
    getCurriculumTree(db, claims),
  ]);
  if (!question) notFound();
  if (question.status !== "pending") redirect(`/imports/${document.id}#${question.id}`);
  const { body, details } = question.input;
  const page = document.pages.find(({ number }) => number === question.pageNumber);
  return (
    <>
      <div className="flex flex-col gap-3">
        <Link
          href={`/imports/${document.id}#${question.id}`}
          className="self-start text-sm font-medium text-primary underline"
        >
          {text.back}
        </Link>
        <h1 className="text-3xl font-extrabold">
          {text.editTitle}: {questions.types[body.content.type]}
        </h1>
      </div>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,28rem)]">
        <div className="flex min-w-0 flex-col gap-6">
          <TypePicker current={body.content.type} />
          <FoundQuestionForm
            // Another type is another question, so the editor starts again.
            key={type ?? ""}
            importId={document.id}
            foundId={question.id}
            initialDetails={{
              ...details,
              source: details.source ?? "",
              tags: details.tags.join(", "),
            }}
            initialBody={body}
            curriculum={curriculum}
            imagesAllowed={getStorage() !== null}
          />
        </div>
        {page && (
          <section
            aria-label={text.document}
            data-scroll-box
            className="max-h-[70dvh] min-w-0 overflow-y-auto rounded-lg border bg-card p-4 xl:sticky xl:top-4 xl:max-h-[calc(100dvh-2rem)]"
          >
            <SourcePage importId={document.id} page={page} region={question.region} />
          </section>
        )}
      </div>
    </>
  );
}
