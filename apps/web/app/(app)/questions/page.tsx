import type { Metadata } from "next";
import Link from "next/link";
import { StatusBadge } from "@/components/question/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { QuestionFiltersForm } from "@/features/questions/question-filters";
import { requireAdult } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { renderFormula } from "@/lib/katex";
import { questionFiltersSchema, type QuestionFilters } from "@/lib/question-schemas";
import { getCurriculumTree } from "@/services/curriculum";
import { listQuestions, listTags, PAGE_SIZE } from "@/services/questions";

const { questions: text } = getMessages();

export const metadata: Metadata = { title: text.title };

function pageHref(filters: QuestionFilters, page: number) {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries({ ...filters, page })) {
    if (value) query.set(name, String(value));
  }
  return `/questions?${query}`;
}

export default async function QuestionsPage({ searchParams }: PageProps<"/questions">) {
  const { claims } = await requireAdult();
  const filters = questionFiltersSchema.parse(await searchParams);
  const db = getDatabase();
  const [{ questions, total }, curriculum, tags] = await Promise.all([
    listQuestions(db, claims, filters),
    getCurriculumTree(db, claims),
    listTags(db, claims),
  ]);
  const isFiltered = Object.entries(filters).some(([name, value]) => name !== "page" && !!value);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{text.title}</h1>
        <div className="flex flex-wrap gap-3">
          <Link href="/curriculum" className={buttonVariants({ variant: "outline" })}>
            {text.curriculum}
          </Link>
          <Link href="/questions/import" className={buttonVariants({ variant: "outline" })}>
            {text.import}
          </Link>
          <Link href="/questions/new" className={buttonVariants()}>
            {text.create}
          </Link>
        </div>
      </div>

      {(total > 0 || isFiltered) && (
        <QuestionFiltersForm
          filters={filters}
          curriculum={curriculum}
          tags={tags}
          isFiltered={isFiltered}
        />
      )}

      {questions.length === 0 ? (
        <div className="rounded-lg border border-dashed bg-card p-6">
          <p className="font-medium">{isFiltered ? text.noMatches : text.none}</p>
          <p className="mt-1 text-muted-foreground">
            {isFiltered ? text.noMatchesHint : text.noneHint}
          </p>
        </div>
      ) : (
        <section aria-label={text.title} className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">{text.count(total)}</p>
          <ul className="divide-y rounded-lg border bg-card">
            {questions.map((question) => (
              <li key={question.id}>
                <Link
                  href={`/questions/${question.id}`}
                  className="flex items-start justify-between gap-4 px-4 py-3 hover:bg-accent/50"
                >
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="line-clamp-2 font-medium wrap-anywhere">
                      {question.excerpt.length === 0
                        ? text.emptyExcerpt
                        : question.excerpt.map((part, index) =>
                            "latex" in part ? (
                              <span
                                key={index}
                                dangerouslySetInnerHTML={{
                                  __html: renderFormula(part.latex, false),
                                }}
                              />
                            ) : (
                              part.text
                            ),
                          )}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {[
                        text.types[question.type],
                        question.subject,
                        question.grade,
                        question.topic,
                        text.difficulties[question.difficulty],
                        text.points(question.score),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    {question.hasDraftChanges && (
                      <span className="text-sm text-accent-foreground">{text.hasDraftChanges}</span>
                    )}
                  </span>
                  <StatusBadge status={question.status} />
                </Link>
              </li>
            ))}
          </ul>
          {pages > 1 && (
            <nav aria-label={text.pages} className="flex items-center justify-center gap-4">
              {filters.page > 1 && (
                <Link
                  href={pageHref(filters, filters.page - 1)}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  {text.previousPage}
                </Link>
              )}
              <span className="text-sm">{text.page(filters.page, pages)}</span>
              {filters.page < pages && (
                <Link
                  href={pageHref(filters, filters.page + 1)}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  {text.nextPage}
                </Link>
              )}
            </nav>
          )}
        </section>
      )}
    </>
  );
}
