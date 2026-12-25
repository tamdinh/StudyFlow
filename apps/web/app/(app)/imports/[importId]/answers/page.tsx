import type { Metadata } from "next";
import Link from "@/components/link";
import { redirect } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { AnswerSheet } from "@/features/imports/answer-sheet";
import { findImport } from "@/features/imports/find-import";
import { mainSubject } from "@/lib/answer-suggestions";
import { requireAdult } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { getCurriculumTree } from "@/services/curriculum";
import { getStorage } from "@/services/files/storage";
import { getAnswerSheet } from "@/services/imports/answers";
import { getSuggestions } from "@/services/imports/suggestions";

const { imports: text } = getMessages();

export const metadata: Metadata = { title: text.sheet.title };

export default async function AnswerSheetPage({
  params,
}: PageProps<"/imports/[importId]/answers">) {
  const { claims } = await requireAdult();
  const document = await findImport(claims, (await params).importId);
  if (document.status !== "ready") redirect(`/imports/${document.id}`);
  const { rows, file } = await getAnswerSheet(getDatabase(), claims, document.id);
  const suggestions = await getSuggestions(getDatabase(), claims, document.id, rows);
  const { subjects } = await getCurriculumTree(getDatabase(), claims);
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <div className="flex min-w-0 flex-col gap-1">
          <Link
            href={`/imports/${document.id}`}
            className="self-start font-semibold text-primary underline"
          >
            {text.back}
          </Link>
          <h1 className="text-3xl font-extrabold wrap-anywhere">
            {text.sheet.title}: {document.fileName}
          </h1>
          <p className="text-muted-foreground">{text.sheet.intro}</p>
        </div>
        {document.exam && (
          <Link
            href={`/exams/${document.exam.id}`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            {document.exam.title}
          </Link>
        )}
      </div>
      <AnswerSheet
        importId={document.id}
        pages={document.pages}
        rows={rows}
        file={file}
        suggestions={suggestions}
        subjects={subjects}
        // What was chosen last, or else what the questions say.
        subjectId={suggestions.run?.subjectId ?? mainSubject(rows) ?? subjects[0]!.id}
        canUpload={getStorage() !== null}
      />
    </>
  );
}
