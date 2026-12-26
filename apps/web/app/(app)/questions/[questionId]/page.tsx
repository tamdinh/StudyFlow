import type { Metadata } from "next";
import Link from "@/components/link";
import { z } from "zod";
import { hasTranslations } from "@studyflow/question-schema";
import { LanguageView } from "@/components/question/language-view";
import { QuestionView } from "@/components/question/question-view";
import { StatusBadge } from "@/components/question/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { QuestionSourceWorkspace } from "@/features/imports/question-source";
import { findQuestion } from "@/features/questions/find-question";
import { QuestionActions } from "@/features/questions/question-actions";
import { requireAdult } from "@/lib/auth/current-user";
import { formatDateTime } from "@/lib/dates";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { getQuestionSource } from "@/services/imports";

const { questions: text } = getMessages();

export const metadata: Metadata = { title: text.title };

const viewSchema = z.object({
  version: z.coerce.number().int().min(1).max(1_000_000).optional().catch(undefined),
  view: z.literal("student").optional().catch(undefined),
});

export default async function QuestionPage({
  params,
  searchParams,
}: PageProps<"/questions/[questionId]">) {
  const { claims } = await requireAdult();
  const { version, view } = viewSchema.parse(await searchParams);
  const question = await findQuestion(claims, (await params).questionId, version);
  const { id, body, latestVersion, publishedVersion } = question;
  const source = await getQuestionSource(getDatabase(), claims, id);
  const isLatest = question.version === latestVersion;
  const hasDraft = publishedVersion !== latestVersion;
  const isStudentView = view === "student";
  const href = (options: { version: number; student: boolean }) => {
    const query = new URLSearchParams();
    if (options.version !== latestVersion) query.set("version", String(options.version));
    if (options.student) query.set("view", "student");
    return `/questions/${id}${query.size > 0 ? `?${query}` : ""}`;
  };
  const place = [question.subject, question.grade, question.curriculum].filter(Boolean).join(" · ");
  const facts: [string, string | null][] = [
    [text.fields.subject, place],
    [text.fields.topic, [question.topic, question.subtopic].filter(Boolean).join(" · ") || null],
    [text.fields.difficulty, text.difficulties[question.difficulty]],
    [text.fields.score, text.points(question.score)],
    [
      text.fields.minutes,
      question.estimatedSeconds === null ? null : text.minutes(question.estimatedSeconds / 60),
    ],
    [text.fields.tags, question.tags.join(", ") || null],
    [text.fields.source, question.source],
  ];
  const panels = (
    <>
      <section
        aria-label={text.content}
        className="flex min-w-0 flex-col gap-5 rounded-lg border bg-card p-5"
      >
        <LanguageView translated={hasTranslations(body.content)}>
          <QuestionView
            content={body.content}
            answerKey={isStudentView ? undefined : body.answerKey}
          />
        </LanguageView>
        <Link
          href={href({ version: question.version, student: !isStudentView })}
          className={buttonVariants({ variant: "outline", size: "sm", className: "self-start" })}
        >
          {isStudentView ? text.withAnswers : text.asStudent}
        </Link>
      </section>
      <div className="flex flex-col gap-6">
        <section aria-labelledby="details" className="rounded-lg border bg-card p-5">
          <h2 id="details" className="mb-3 font-semibold">
            {text.details}
          </h2>
          <dl className="flex flex-col gap-3 text-sm">
            {facts.map(
              ([label, value]) =>
                value && (
                  <div key={label}>
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="wrap-anywhere">{value}</dd>
                  </div>
                ),
            )}
          </dl>
        </section>
        <section aria-labelledby="versions" className="rounded-lg border bg-card p-5">
          <h2 id="versions" className="mb-3 font-semibold">
            {text.versions}
          </h2>
          <ul className="flex flex-col gap-2 text-sm">
            {question.versions.map(({ version: number, publishedAt }) => (
              <li key={number}>
                <Link
                  href={href({ version: number, student: false })}
                  aria-current={number === question.version ? "true" : undefined}
                  className="font-medium text-primary underline aria-[current]:text-foreground aria-[current]:no-underline"
                >
                  {text.version(number)}
                </Link>{" "}
                <span className="text-muted-foreground">
                  {publishedAt ? text.publishedOn(formatDateTime(publishedAt)) : text.notPublished}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
  return (
    <>
      <div className="flex flex-col gap-3">
        <Link href="/questions" className="self-start text-sm font-medium text-primary underline">
          {text.title}
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-extrabold">{text.types[question.type]}</h1>
          <StatusBadge status={question.status} />
        </div>
        {isLatest && hasDraft && publishedVersion !== null && (
          <p className="rounded-md border bg-accent px-4 py-3 text-sm text-accent-foreground">
            {text.draftNotice(publishedVersion)}
          </p>
        )}
        {!isLatest && (
          <p className="rounded-md border bg-accent px-4 py-3 text-sm text-accent-foreground">
            {text.oldVersionNotice(question.version)}{" "}
            <Link href={`/questions/${id}`} className="font-medium underline">
              {text.showLatest}
            </Link>
          </p>
        )}
      </div>

      {isLatest && (
        <QuestionActions
          questionId={id}
          status={question.status}
          wasPublished={publishedVersion !== null}
          hasDraft={hasDraft}
        />
      )}

      {source ? (
        <QuestionSourceWorkspace source={source}>{panels}</QuestionSourceWorkspace>
      ) : (
        <div className="grid items-start gap-8 lg:grid-cols-[1fr_20rem]">{panels}</div>
      )}
    </>
  );
}
