"use client";

import { examModes, findExamProblems, type ExamProblem } from "@studyflow/exam-engine";
import { newPartId, type ExcerptPart, type QuestionType } from "@studyflow/question-schema";
import { sumScores } from "@studyflow/scoring-engine";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { FormField } from "@/components/form-field";
import { Excerpt } from "@/components/question/excerpt";
import { SubmitButton } from "@/components/submit-button";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { DecimalInput } from "@/features/questions/decimal-input";
import { fromLocalInput } from "@/lib/dates";
import {
  examInputSchema,
  MAX_SECTIONS,
  resultReleases,
  type ExamDetails,
  type ExamDraft,
  type ResultRelease,
} from "@/lib/exam-schemas";
import { getMessages } from "@/lib/i18n";
import type { CurriculumTree } from "@/services/curriculum";
import { publishExamAction, saveExamAction } from "./actions";
import { ExamProblems } from "./exam-problems";
import { QuestionPicker } from "./question-picker";

type NumberField = "durationMinutes" | "passingPercent" | "maxAttempts";
type TimeField = "startsAt" | "endsAt";
/** While someone is typing, numbers and times are text. */
export type ExamFormDetails = Omit<ExamDetails, NumberField | TimeField | "description"> &
  Record<NumberField | TimeField | "description", string>;

export type ExamFormQuestion = {
  id: string;
  type: QuestionType;
  excerpt: ExcerptPart[];
  score: number;
  points: number | null;
};
export type ExamFormSection = { title: string; questions: ExamFormQuestion[] };
type Section = ExamFormSection & { key: string };

type ExamFormProps = {
  /** Null for a new exam. */
  examId: string | null;
  isPublished: boolean;
  /** Its questions stay as they are: none is added, removed or moved. */
  isOfficial?: boolean;
  initialDetails: ExamFormDetails;
  initialSections: ExamFormSection[];
  curriculum: CurriculumTree;
};

/** What usually goes with a mode. Only suggested while an exam is new. */
const usual: Record<ExamDetails["mode"], Partial<ExamFormDetails>> = {
  practice: { durationMinutes: "", maxAttempts: "", resultRelease: "immediate", allowReview: true },
  timed: { durationMinutes: "45", maxAttempts: "1", resultRelease: "manual", allowReview: true },
  homework: {
    durationMinutes: "",
    maxAttempts: "1",
    resultRelease: "immediate",
    allowReview: true,
  },
};

/** Text that is not a whole number becomes one that the schema refuses. */
const toNumber = (text: string) => (text.trim() === "" ? null : Number(text));

/**
 * Settings and questions are saved together. Like the question form, it keeps its own state, because
 * its value is one nested document.
 */
export function ExamForm({
  examId,
  isPublished,
  isOfficial = false,
  initialDetails,
  initialSections,
  curriculum,
}: ExamFormProps) {
  const { exams: text, form, questions: questionText } = getMessages();
  const router = useRouter();
  const [details, setDetails] = useState(initialDetails);
  const [sections, setSections] = useState<Section[]>(() =>
    initialSections.map((section, index) => ({ ...section, key: String(index) })),
  );
  const [isDirty, setIsDirty] = useState(false);
  const [error, setError] = useState<string>();
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [problems, setProblems] = useState<ExamProblem[]>([]);
  const [pending, startTransition] = useTransition();
  /** Which of the two buttons was pressed. */
  const [publishing, setPublishing] = useState(false);
  const messages = useRef<HTMLDivElement>(null);
  const settingsId = useId();
  const questionsId = useId();

  useEffect(() => {
    if (!isDirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty]);

  const change = (next: Partial<ExamFormDetails>) => {
    setIsDirty(true);
    setDetails((current) => ({ ...current, ...next }));
  };
  const changeSections = (update: (current: Section[]) => Section[]) => {
    setIsDirty(true);
    setSections(update);
  };
  const changeSection = (index: number, next: Partial<Section>) =>
    changeSections((current) =>
      current.map((section, position) => (position === index ? { ...section, ...next } : section)),
    );
  const changeQuestion = (id: string, points: number | null) =>
    changeSections((current) =>
      current.map((section) => ({
        ...section,
        questions: section.questions.map((question) =>
          question.id === id ? { ...question, points } : question,
        ),
      })),
    );
  /** One step up or down. At the edge of a section, into the next one. */
  const move = (sectionIndex: number, index: number, step: -1 | 1) =>
    changeSections((current) => {
      const next = current.map((section) => ({ ...section, questions: [...section.questions] }));
      const from = next[sectionIndex]!.questions;
      const target = index + step;
      if (target >= 0 && target < from.length) {
        [from[index], from[target]] = [from[target]!, from[index]!];
        return next;
      }
      const other = next[sectionIndex + step];
      if (!other) return current;
      const [question] = from.splice(index, 1);
      if (step === 1) other.questions.unshift(question!);
      else other.questions.push(question!);
      return next;
    });

  const fail = (message: string | undefined, found: ExamProblem[] = []) => {
    setError(found.length > 0 ? undefined : message);
    setProblems(found);
    messages.current?.scrollIntoView({ block: "center" });
  };

  const save = (publish: boolean) => {
    setPublishing(publish);
    startTransition(async () => {
      setError(undefined);
      setProblems([]);
      const draft: ExamDraft = {
        details: {
          ...details,
          durationMinutes: toNumber(details.durationMinutes),
          passingPercent: toNumber(details.passingPercent),
          maxAttempts: toNumber(details.maxAttempts),
          startsAt: fromLocalInput(details.startsAt),
          endsAt: fromLocalInput(details.endsAt),
        },
        sections: sections.map(({ title, questions }) => ({
          title,
          questions: questions.map(({ id, points }) => ({ questionId: id, points })),
        })),
      };
      const parsed = examInputSchema.safeParse(draft);
      const wrong = parsed.success ? [] : parsed.error.issues.map(({ path }) => path[1]);
      setFieldErrors(
        Object.fromEntries(
          (["title", "durationMinutes", "passingPercent", "maxAttempts"] as const)
            .filter((field) => wrong.includes(field))
            .map((field) => [field, text.errors[field]]),
        ),
      );
      if (!parsed.success) return fail(text.errors.other);
      const missing =
        publish || isPublished
          ? findExamProblems({ ...parsed.data.details, sections: parsed.data.sections })
          : [];
      if (missing.length > 0) return fail(undefined, missing);
      const failed = () => ({ ok: false, error: form.failed }) as const;
      const saved = await saveExamAction(examId, draft).catch(failed);
      if (!saved.ok) return fail(saved.error, "problems" in saved ? saved.problems : []);
      setIsDirty(false);
      if (publish) await publishExamAction(saved.id).catch(failed);
      // If publishing failed, the exam's page still offers it and says what is missing.
      router.push(`/exams/${saved.id}`);
    });
  };

  const all = sections.flatMap(({ questions }) => questions);
  const total = sumScores(all.map(({ points, score }) => points ?? score));
  const startOf = (index: number) =>
    sections.slice(0, index).reduce((sum, { questions }) => sum + questions.length, 0);
  const labelOf = (section: Section, index: number) =>
    section.title.trim() || text.section(index + 1);

  const numberField = (name: NumberField, label: string, hint: string) => (
    <FormField label={label} hint={hint} error={fieldErrors[name]}>
      {(control) => (
        <Input
          {...control}
          inputMode="numeric"
          autoComplete="off"
          value={details[name]}
          onChange={(event) => change({ [name]: event.target.value })}
        />
      )}
    </FormField>
  );
  const timeField = (name: TimeField, label: string) => (
    <FormField label={label} hint={text.fields.timeHint}>
      {(control) => (
        <Input
          {...control}
          type="datetime-local"
          value={details[name]}
          onChange={(event) => change({ [name]: event.target.value })}
        />
      )}
    </FormField>
  );
  const checkbox = (name: "shuffleQuestions" | "shuffleOptions" | "allowReview", label: string) => (
    <label className="flex items-start gap-3 text-sm">
      <input
        type="checkbox"
        className="mt-0.5 size-4 accent-primary"
        checked={details[name]}
        onChange={(event) => change({ [name]: event.target.checked })}
      />
      {label}
    </label>
  );
  const options = (list: { id: string; name: string }[]) =>
    list.map(({ id, name }) => (
      <option key={id} value={id}>
        {name}
      </option>
    ));

  return (
    <form
      method="post"
      noValidate
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        save(false);
      }}
    >
      {isPublished && <Alert>{text.publishedNotice}</Alert>}
      {isOfficial && <Alert>{text.official.locked}</Alert>}
      <section
        aria-labelledby={settingsId}
        className="flex flex-col gap-4 rounded-lg border bg-card p-4 sm:p-5"
      >
        <h2 id={settingsId} className="text-lg font-bold">
          {text.settings}
        </h2>
        <FormField label={text.fields.title} error={fieldErrors.title}>
          {(control) => (
            <Input
              {...control}
              autoComplete="off"
              maxLength={200}
              value={details.title}
              onChange={(event) => change({ title: event.target.value })}
            />
          )}
        </FormField>
        <FormField label={text.fields.description} hint={text.fields.descriptionHint}>
          {(control) => (
            <Textarea
              {...control}
              maxLength={5000}
              value={details.description}
              onChange={(event) => change({ description: event.target.value })}
            />
          )}
        </FormField>
        <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <FormField label={questionText.fields.subject}>
            {(control) => (
              <NativeSelect
                {...control}
                value={details.subjectId}
                onChange={(event) => change({ subjectId: event.target.value })}
              >
                {options(curriculum.subjects)}
              </NativeSelect>
            )}
          </FormField>
          <FormField label={questionText.fields.grade}>
            {(control) => (
              <NativeSelect
                {...control}
                value={details.gradeId}
                onChange={(event) => change({ gradeId: event.target.value })}
              >
                {options(curriculum.grades)}
              </NativeSelect>
            )}
          </FormField>
          <FormField label={text.fields.mode}>
            {(control) => (
              <NativeSelect
                {...control}
                value={details.mode}
                onChange={(event) => {
                  const mode = event.target.value as ExamDetails["mode"];
                  change({ mode, ...(examId === null ? usual[mode] : {}) });
                }}
              >
                {examModes.map((mode) => (
                  <option key={mode} value={mode}>
                    {text.modes[mode]}
                  </option>
                ))}
              </NativeSelect>
            )}
          </FormField>
          {numberField("durationMinutes", text.fields.duration, text.fields.durationHint)}
          {numberField("maxAttempts", text.fields.maxAttempts, text.fields.maxAttemptsHint)}
          {numberField("passingPercent", text.fields.passing, text.fields.passingHint)}
          {timeField("startsAt", text.fields.startsAt)}
          {timeField("endsAt", text.fields.endsAt)}
          <FormField label={text.fields.release}>
            {(control) => (
              <NativeSelect
                {...control}
                value={details.resultRelease}
                onChange={(event) => change({ resultRelease: event.target.value as ResultRelease })}
              >
                {resultReleases.map((release) => (
                  <option key={release} value={release}>
                    {text.fields.releases[release]}
                  </option>
                ))}
              </NativeSelect>
            )}
          </FormField>
        </div>
        <div className="flex flex-wrap gap-x-8 gap-y-3">
          {checkbox("shuffleQuestions", text.fields.shuffleQuestions)}
          {checkbox("shuffleOptions", text.fields.shuffleOptions)}
          {checkbox("allowReview", text.fields.allowReview)}
        </div>
      </section>

      <section aria-labelledby={questionsId} className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id={questionsId} className="text-lg font-bold">
            {text.questions}
          </h2>
          <p className="text-sm text-muted-foreground">
            {text.questionCount(all.length)} · {text.totalScore(total)}
          </p>
        </div>
        {sections.map((section, sectionIndex) => (
          <section
            key={section.key}
            aria-label={text.section(sectionIndex + 1)}
            className="flex flex-col gap-4 rounded-lg border bg-card p-5"
          >
            {sections.length > 1 && (
              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-0 flex-1">
                  <FormField label={`${text.section(sectionIndex + 1)}: ${text.sectionTitle}`}>
                    {(control) => (
                      <Input
                        {...control}
                        autoComplete="off"
                        maxLength={200}
                        value={section.title}
                        onChange={(event) =>
                          changeSection(sectionIndex, { title: event.target.value })
                        }
                      />
                    )}
                  </FormField>
                </div>
                {!isOfficial && (
                  <Button
                    variant="outline"
                    onClick={() =>
                      changeSections((current) =>
                        current.filter((_, position) => position !== sectionIndex),
                      )
                    }
                  >
                    {text.removeSection}
                  </Button>
                )}
              </div>
            )}
            {section.questions.length === 0 ? (
              <p className="text-muted-foreground">{text.emptySection}</p>
            ) : (
              <ol className="divide-y rounded-md border">
                {section.questions.map((question, index) => {
                  const number = startOf(sectionIndex) + index + 1;
                  const isFirst = number === 1 && sectionIndex === 0;
                  const isLast =
                    index === section.questions.length - 1 && sectionIndex === sections.length - 1;
                  return (
                    <li
                      key={question.id}
                      aria-label={text.question(number)}
                      className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3"
                    >
                      <span className="min-w-0 basis-full sm:flex-1 sm:basis-0">
                        <span className="line-clamp-2 wrap-anywhere">
                          <span className="font-medium">{number}.</span>{" "}
                          <Excerpt parts={question.excerpt} />
                        </span>
                        <span className="text-sm text-muted-foreground">
                          {questionText.types[question.type]}
                        </span>
                      </span>
                      {question.type === "reading" ? (
                        <span className="w-32 text-sm text-muted-foreground">
                          {questionText.points(question.score)}
                          <span className="block">{text.fixedPoints}</span>
                        </span>
                      ) : (
                        <div className="w-32">
                          <DecimalInput
                            label={text.points(text.question(number).toLowerCase())}
                            value={question.points ?? question.score}
                            // Nothing typed yet is not a score, and the schema says so on saving.
                            onChange={(points) => changeQuestion(question.id, points ?? 0)}
                          />
                        </div>
                      )}
                      {!isOfficial && (
                        <span className="flex gap-1">
                          <Button
                            size="sm"
                            variant="outline"
                            aria-label={text.moveUp(number)}
                            disabled={isFirst}
                            onClick={() => move(sectionIndex, index, -1)}
                          >
                            <ArrowUp aria-hidden className="size-4" />
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            aria-label={text.moveDown(number)}
                            disabled={isLast}
                            onClick={() => move(sectionIndex, index, 1)}
                          >
                            <ArrowDown aria-hidden className="size-4" />
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            aria-label={text.remove(number)}
                            onClick={() =>
                              changeSection(sectionIndex, {
                                questions: section.questions.filter(({ id }) => id !== question.id),
                              })
                            }
                          >
                            <X aria-hidden className="size-4" />
                          </Button>
                        </span>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        ))}
        {!isOfficial && (
          <Button
            variant="outline"
            className="self-start"
            disabled={sections.length >= MAX_SECTIONS}
            onClick={() =>
              changeSections((current) => [
                ...current,
                { key: newPartId(), title: "", questions: [] },
              ])
            }
          >
            <Plus aria-hidden className="size-4" />
            {text.addSection}
          </Button>
        )}
      </section>

      {!isOfficial && (
        <QuestionPicker
          // It starts again with the exam's own subject and grade when those change.
          key={`${details.subjectId} ${details.gradeId}`}
          curriculum={curriculum}
          subjectId={details.subjectId}
          gradeId={details.gradeId}
          usedIds={all.map(({ id }) => id)}
          sectionLabels={sections.map(labelOf)}
          onAdd={(added, index) =>
            changeSections((current) => {
              const used = current.flatMap(({ questions }) => questions.map(({ id }) => id));
              const fresh = added
                .filter(({ id }) => !used.includes(id))
                .map(({ id, type, excerpt, score }) => ({
                  id,
                  type,
                  excerpt,
                  score,
                  points: null,
                }));
              return current.map((section, position) =>
                position === index
                  ? { ...section, questions: [...section.questions, ...fresh] }
                  : section,
              );
            })
          }
        />
      )}

      <div ref={messages} className="flex flex-col gap-3 empty:hidden">
        {error && <Alert variant="error">{error}</Alert>}
        {problems.length > 0 && <ExamProblems problems={problems} />}
      </div>
      <div className="flex flex-wrap gap-3">
        <SubmitButton pending={pending && !publishing} disabled={pending}>
          {form.save}
        </SubmitButton>
        {!isPublished && (
          <Button
            variant="outline"
            disabled={pending}
            pending={pending && publishing}
            onClick={() => save(true)}
          >
            {text.saveAndPublish}
          </Button>
        )}
        <Link
          href={examId ? `/exams/${examId}` : "/exams"}
          className={buttonVariants({ variant: "outline" })}
        >
          {form.cancel}
        </Link>
      </div>
    </form>
  );
}
