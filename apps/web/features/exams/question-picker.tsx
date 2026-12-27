"use client";

import { questionTypes } from "@studyflow/question-schema";
import { Plus } from "lucide-react";
import Link from "@/components/link";
import { useEffect, useState, useTransition } from "react";
import { Excerpt } from "@/components/question/excerpt";
import { FormField } from "@/components/form-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { NativeSelect } from "@/components/ui/native-select";
import { MAX_EXAM_QUESTIONS } from "@/lib/exam-schemas";
import { getMessages } from "@/lib/i18n";
import { difficulties, PICKER_SIZE } from "@/lib/question-schemas";
import type { CurriculumTree } from "@/services/curriculum";
import type { PublishedQuestion } from "@/services/questions";
import { findExamQuestionsAction } from "./actions";

type QuestionPickerProps = {
  curriculum: CurriculumTree;
  /** Those of the exam, to begin with. */
  subjectId: string;
  gradeId: string;
  /** Questions that are in the exam already. */
  usedIds: string[];
  sectionLabels: string[];
  onAdd: (questions: PublishedQuestion[], section: number) => void;
};

const none = { q: "", topic: "", type: "", difficulty: "" };

/** Finds published questions, to add one by one or a number of them at random. */
export function QuestionPicker({
  curriculum,
  subjectId,
  gradeId,
  usedIds,
  sectionLabels,
  onAdd,
}: QuestionPickerProps) {
  const { exams, form, questions: text } = getMessages();
  const { picker } = exams;
  const [filters, setFilters] = useState({ ...none, subject: subjectId, grade: gradeId });
  const [found, setFound] = useState<PublishedQuestion[]>();
  const [chosenSection, setChosenSection] = useState(0);
  const [randomCount, setRandomCount] = useState("5");
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const section = Math.min(chosenSection, sectionLabels.length - 1);

  const used = usedIds.join();

  // Typing changes the filters at every key, so this waits for a pause.
  useEffect(() => {
    let isCurrent = true;
    const timer = setTimeout(() => {
      findExamQuestionsAction({ filters, without: used ? used.split(",") : [] })
        .then((list) => {
          if (!isCurrent) return;
          setFound(list);
          setError(undefined);
        })
        .catch(() => isCurrent && setError(form.requestFailed));
    }, 250);
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [filters, used, form.requestFailed]);

  const change = (next: Partial<typeof filters>) => {
    setNotice(undefined);
    setFilters((current) => ({ ...current, ...next }));
  };
  const room = MAX_EXAM_QUESTIONS - usedIds.length;
  const wanted = Number(randomCount);
  const canDraw = Number.isInteger(wanted) && wanted >= 1 && wanted <= room;
  const draw = () =>
    startTransition(async () => {
      try {
        const drawn = await findExamQuestionsAction({ filters, without: usedIds, draw: wanted });
        onAdd(drawn, section);
        setNotice(drawn.length < wanted ? picker.fewer(drawn.length) : undefined);
        setError(undefined);
      } catch {
        setError(form.requestFailed);
      }
    });

  const topics = curriculum.curricula
    .filter((item) => item.subjectId === filters.subject && item.gradeId === filters.grade)
    .flatMap((item) => item.topics);
  const available = found?.filter(({ id }) => !usedIds.includes(id));
  const selects = [
    { name: "subject", label: text.fields.subject, all: false, options: curriculum.subjects },
    { name: "grade", label: text.fields.grade, all: false, options: curriculum.grades },
    { name: "topic", label: text.fields.topic, all: true, options: topics },
    {
      name: "type",
      label: text.fields.type,
      all: true,
      options: questionTypes.map((id) => ({ id, name: text.types[id] })),
    },
    {
      name: "difficulty",
      label: text.fields.difficulty,
      all: true,
      options: difficulties.map((id) => ({ id, name: text.difficulties[id] })),
    },
  ] as const;

  return (
    <section
      aria-label={picker.title}
      className="flex flex-col gap-4 rounded-lg border bg-card p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">{picker.title}</h2>
          <p className="text-sm text-muted-foreground">{picker.hint}</p>
        </div>
        <Link
          href="/questions/new"
          target="_blank"
          className="text-sm font-medium text-primary underline"
        >
          {picker.write}
        </Link>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <FormField label={picker.search}>
          {(control) => (
            <Input
              {...control}
              type="search"
              maxLength={200}
              value={filters.q}
              // Enter would save the whole exam.
              onKeyDown={(event) => event.key === "Enter" && event.preventDefault()}
              onChange={(event) => change({ q: event.target.value })}
            />
          )}
        </FormField>
        {selects.map(({ name, label, all, options }) => (
          <FormField key={name} label={label}>
            {(control) => (
              <NativeSelect
                {...control}
                value={filters[name]}
                onChange={(event) =>
                  change({
                    ...(name === "subject" || name === "grade" ? { topic: "" } : {}),
                    [name]: event.target.value,
                  })
                }
              >
                {all && <option value="">{text.filters.all}</option>}
                {options.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </NativeSelect>
            )}
          </FormField>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-4 border-t pt-4">
        {sectionLabels.length > 1 && (
          <div className="w-52">
            <FormField label={picker.into}>
              {(control) => (
                <NativeSelect
                  {...control}
                  value={section}
                  onChange={(event) => setChosenSection(Number(event.target.value))}
                >
                  {sectionLabels.map((label, index) => (
                    <option key={index} value={index}>
                      {label}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </FormField>
          </div>
        )}
        <div className="w-40">
          <FormField label={picker.randomCount}>
            {(control) => (
              <Input
                {...control}
                inputMode="numeric"
                autoComplete="off"
                value={randomCount}
                onKeyDown={(event) => event.key === "Enter" && event.preventDefault()}
                onChange={(event) => setRandomCount(event.target.value)}
              />
            )}
          </FormField>
        </div>
        <Button variant="outline" pending={pending} disabled={!canDraw} onClick={draw}>
          {picker.random}
        </Button>
        <p className="basis-full text-sm text-muted-foreground">{picker.randomHint}</p>
      </div>
      {error && <Alert variant="error">{error}</Alert>}
      {notice && <Alert>{notice}</Alert>}
      {found === undefined && !error && (
        <p className="flex items-center gap-2 text-muted-foreground">
          <Spinner />
          {form.loading}
        </p>
      )}
      {available?.length === 0 && <p className="text-muted-foreground">{picker.none}</p>}
      {available && available.length > 0 && (
        <ul className="max-h-96 divide-y overflow-y-auto rounded-md border">
          {available.map((question) => (
            <li key={question.id} className="flex items-start justify-between gap-3 px-4 py-2">
              <span className="min-w-0">
                <span className="line-clamp-2 wrap-anywhere">
                  <Excerpt parts={question.excerpt} />
                </span>
                <span className="text-sm text-muted-foreground">
                  {[
                    text.types[question.type],
                    question.topic,
                    text.difficulties[question.difficulty],
                    text.points(question.score),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={room <= 0}
                onClick={() => onAdd([question], section)}
              >
                <Plus aria-hidden className="size-4" />
                {picker.add}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {found && found.length >= PICKER_SIZE && (
        <p className="text-sm text-muted-foreground">{picker.limited(found.length)}</p>
      )}
    </section>
  );
}
