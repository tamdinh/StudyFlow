import type { Metadata } from "next";
import { AddEntry } from "@/features/curriculum/add-entry";
import { EntryActions } from "@/features/curriculum/entry-actions";
import { SubjectGradePicker } from "@/features/curriculum/subject-grade-picker";
import { requireAdult } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { questionFiltersSchema } from "@/lib/question-schemas";
import { getCurriculumTree, type Curriculum } from "@/services/curriculum";

const { curriculum: text } = getMessages();

export const metadata: Metadata = { title: text.title };

// The specification's example grade, where the shared curricula are.
const FIRST_GRADE_LEVEL = 5;

export default async function CurriculumPage({ searchParams }: PageProps<"/curriculum">) {
  const { claims } = await requireAdult();
  const wanted = questionFiltersSchema.parse(await searchParams);
  const { subjects, grades, curricula } = await getCurriculumTree(getDatabase(), claims);
  const subject = subjects.find(({ id }) => id === wanted.subject) ?? subjects[0]!;
  const grade =
    grades.find(({ id }) => id === wanted.grade) ??
    grades.find(({ level }) => level === FIRST_GRADE_LEVEL)!;
  const shown = curricula.filter(
    ({ subjectId, gradeId }) => subjectId === subject.id && gradeId === grade.id,
  );
  return (
    <>
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-extrabold">{text.title}</h1>
        <p className="max-w-2xl text-muted-foreground">{text.hint}</p>
      </div>

      <div className="grid items-start gap-8 lg:grid-cols-2">
        <section aria-labelledby="curricula" className="flex min-w-0 flex-col gap-4">
          <h2 id="curricula" className="text-xl font-bold">
            {text.curricula}
          </h2>
          <SubjectGradePicker
            subjects={subjects}
            grades={grades}
            subjectId={subject.id}
            gradeId={grade.id}
          />
          {shown.map((curriculum) => (
            <CurriculumCard key={curriculum.id} curriculum={curriculum} />
          ))}
          <AddEntry
            key={`${subject.id}-${grade.id}`}
            entry={{ kind: "curriculum", subjectId: subject.id, gradeId: grade.id }}
          />
        </section>

        <section aria-labelledby="subjects" className="flex min-w-0 flex-col gap-4">
          <h2 id="subjects" className="text-xl font-bold">
            {text.subjects}
          </h2>
          <ul className="divide-y rounded-lg border bg-card">
            {subjects.map(({ id, name, isOwn }) => (
              <li
                key={id}
                className="flex min-h-14 flex-wrap items-center justify-between gap-3 px-4 py-2"
              >
                <span className="wrap-anywhere">{name}</span>
                {isOwn ? <EntryActions kind="subject" id={id} name={name} /> : <Shared />}
              </li>
            ))}
          </ul>
          <AddEntry entry={{ kind: "subject" }} />
        </section>
      </div>
    </>
  );
}

const Shared = () => <span className="text-sm text-muted-foreground">{text.shared}</span>;

function CurriculumCard({ curriculum }: { curriculum: Curriculum }) {
  const { id, name, isOwn, topics } = curriculum;
  return (
    <section aria-label={name} className="flex flex-col gap-4 rounded-lg border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-semibold wrap-anywhere">{name}</h3>
        {isOwn ? <EntryActions kind="curriculum" id={id} name={name} /> : <Shared />}
      </div>
      {topics.length === 0 && <p className="text-muted-foreground">{text.noTopics}</p>}
      {topics.length > 0 && (
        <ul className="divide-y rounded-md border">
          {topics.map((topic) => (
            <li key={topic.id} className="flex flex-col gap-3 px-4 py-2">
              <div className="flex min-h-9 flex-wrap items-center justify-between gap-3">
                <span className="font-medium wrap-anywhere">{topic.name}</span>
                {isOwn && <EntryActions kind="topic" id={topic.id} name={topic.name} />}
              </div>
              {topic.subtopics.length > 0 && (
                <ul className="flex flex-col gap-2 border-l pl-4">
                  {topic.subtopics.map((subtopic) => (
                    <li
                      key={subtopic.id}
                      className="flex min-h-9 flex-wrap items-center justify-between gap-3"
                    >
                      <span className="wrap-anywhere">{subtopic.name}</span>
                      {isOwn && (
                        <EntryActions kind="subtopic" id={subtopic.id} name={subtopic.name} />
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {isOwn && (
                <details>
                  <summary className="cursor-pointer py-1 text-sm font-medium text-primary">
                    {text.addSubtopic}
                  </summary>
                  <div className="pt-2">
                    <AddEntry
                      entry={{ kind: "subtopic", topicId: topic.id }}
                      parentName={topic.name}
                    />
                  </div>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
      {isOwn && <AddEntry entry={{ kind: "topic", curriculumId: id }} />}
    </section>
  );
}
