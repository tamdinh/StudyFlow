import type { Metadata } from "next";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { UploadForm } from "@/features/imports/upload-form";
import { requireAdult } from "@/lib/auth/current-user";
import { formatDateTime } from "@/lib/dates";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { getCurriculumTree } from "@/services/curriculum";
import { getStorage } from "@/services/files/storage";
import { listImports } from "@/services/imports";

const { imports: text, questions } = getMessages();

export const metadata: Metadata = { title: text.title };

export default async function ImportsPage() {
  const { claims } = await requireAdult();
  const db = getDatabase();
  const [imports, curriculum] = await Promise.all([
    listImports(db, claims),
    getCurriculumTree(db, claims),
  ]);
  return (
    <>
      <div className="flex max-w-3xl flex-col gap-3">
        <Link href="/questions" className="self-start text-sm font-medium text-primary underline">
          {questions.title}
        </Link>
        <h1 className="text-2xl font-semibold">{text.title}</h1>
        <p>{text.intro}</p>
      </div>
      <div className="max-w-3xl">
        {getStorage() ? (
          <UploadForm
            curriculum={curriculum}
            initialPlacement={{
              subjectId: curriculum.subjects[0]!.id,
              gradeId: curriculum.grades[0]!.id,
              curriculumId: null,
              topicId: null,
              subtopicId: null,
            }}
          />
        ) : (
          <Alert>{text.unavailable}</Alert>
        )}
      </div>
      <section aria-labelledby="documents" className="flex max-w-3xl flex-col gap-3">
        <h2 id="documents" className="text-lg font-semibold">
          {text.list}
        </h2>
        {imports.length === 0 ? (
          <p className="text-muted-foreground">{text.none}</p>
        ) : (
          <ul className="divide-y rounded-lg border bg-card">
            {imports.map(({ id, fileName, status, createdAt, ...counts }) => (
              <li key={id}>
                <Link
                  href={`/imports/${id}`}
                  className="flex flex-col gap-1 px-4 py-3 hover:bg-accent/50"
                >
                  <span className="font-medium wrap-anywhere">{fileName}</span>
                  <span className="text-sm text-muted-foreground">
                    {formatDateTime(createdAt)} ·{" "}
                    {status === "ready"
                      ? text.counts(counts.pending, counts.approved, counts.rejected)
                      : text.statuses[status]}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
