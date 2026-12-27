import type { Metadata } from "next";
import Link from "@/components/link";
import { Alert } from "@/components/ui/alert";
import { UploadForm } from "@/features/imports/upload-form";
import { requireAdult } from "@/lib/auth/current-user";
import { formatDateTime } from "@/lib/dates";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { getCurriculumTree } from "@/services/curriculum";
import { getStorage } from "@/services/files/storage";
import { listImports } from "@/services/imports";
import { listFamilyStudents } from "@/services/students";

const { imports: text } = getMessages();

export const metadata: Metadata = { title: text.title };

export default async function ImportsPage() {
  const { claims } = await requireAdult();
  const db = getDatabase();
  const [imports, curriculum, students] = await Promise.all([
    listImports(db, claims),
    getCurriculumTree(db, claims),
    listFamilyStudents(db, claims),
  ]);
  // What a document does not state is filled in with the likeliest: maths, for a child's class.
  const subject =
    curriculum.subjects.find(({ name, isOwn }) => !isOwn && name === "Toán") ??
    curriculum.subjects[0]!;
  const level = students.find(({ gradeLevel }) => gradeLevel)?.gradeLevel;
  const grade = curriculum.grades.find((each) => each.level === level) ?? curriculum.grades[0]!;
  return (
    <>
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-extrabold">{text.title}</h1>
        <p className="text-muted-foreground">{text.intro}</p>
      </div>
      <div>
        {getStorage() ? (
          <UploadForm
            curriculum={curriculum}
            initialPlacement={{
              subjectId: subject.id,
              gradeId: grade.id,
              curriculumId: null,
              topicId: null,
              subtopicId: null,
            }}
          />
        ) : (
          <Alert>{text.unavailable}</Alert>
        )}
      </div>
      <section aria-labelledby="documents" className="flex flex-col gap-3">
        <h2 id="documents" className="text-lg font-bold">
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
