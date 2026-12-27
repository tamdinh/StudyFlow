"use client";

import {
  emptyRichText,
  findProblems,
  MAX_PARTS,
  newPartId,
  simpleQuestionTypes,
  tidyBody,
  type Problem,
  type QuestionBody,
  type SimpleBody,
  type SimpleKey,
  type SimpleQuestionType,
} from "@studyflow/question-schema";
import { Plus } from "lucide-react";
import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { FormField } from "@/components/form-field";
import { SubmitButton } from "@/components/submit-button";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { getMessages } from "@/lib/i18n";
import {
  difficulties,
  questionInputSchema,
  totalScore,
  type QuestionDraft,
  type SaveQuestionResult,
} from "@/lib/question-schemas";
import type { CurriculumTree } from "@/services/curriculum";
import { publishQuestionAction, saveQuestionAction } from "./actions";
import { AnswerEditor } from "./answer-editor";
import { Classification } from "./classification";
import { DecimalInput } from "./decimal-input";
import { ProblemList } from "./problem-list";
import { RichTextEditor } from "./rich-text-editor";
import { RichTextTools } from "./rich-text-tools";
import { startingBody } from "./starting-body";

/** While someone is typing, a number can be missing. */
type Details = Omit<QuestionDraft["details"], "score" | "tags" | "source"> & {
  score: number | null;
  tags: string;
  source: string;
};

/** Where the form puts a question. The functions are Server Actions, or call one. */
export type Destination = {
  save: (draft: QuestionDraft) => Promise<SaveQuestionResult>;
  publish: (id: string) => Promise<SaveQuestionResult>;
  publishLabel: string;
  /** The page to open afterwards. Null when nothing was saved. */
  pathAfter: (id: string | null) => string;
};

const questionBank = (questionId: string | null, returnTo?: string): Destination => ({
  save: (draft) => saveQuestionAction(questionId, draft),
  publish: publishQuestionAction,
  publishLabel: getMessages().questions.saveAndPublish,
  // If publishing failed, the question's page still offers it and says what is missing.
  pathAfter: (id) => {
    if (returnTo) return returnTo;
    const target = id ?? questionId;
    return target ? `/questions/${target}` : "/questions";
  },
});

type QuestionFormProps = {
  /** Null for a new question. */
  questionId: string | null;
  initialDetails: Details;
  initialBody: QuestionBody;
  curriculum: CurriculumTree;
  imagesAllowed: boolean;
  /** Where to go back to from the question bank's editor, instead of the question's page. */
  returnTo?: string;
  /** The question bank, unless told otherwise. */
  destination?: Destination;
};

/**
 * Its values are kept here rather than in React Hook Form: they are one nested document whose shape
 * depends on the question's type, and most fields are rich text editors. The same Zod schema as on
 * the server checks it.
 */
export function QuestionForm({
  questionId,
  initialDetails,
  initialBody,
  curriculum,
  imagesAllowed,
  returnTo,
  destination = questionBank(questionId, returnTo),
}: QuestionFormProps) {
  const { form, questions: text } = getMessages();
  const router = useRouter();
  const [details, setDetails] = useState(initialDetails);
  const [body, setBody] = useState(initialBody);
  const [isDirty, setIsDirty] = useState(false);
  const [error, setError] = useState<string>();
  const [problems, setProblems] = useState<Problem[]>([]);
  const [pending, startTransition] = useTransition();
  /** Which of the two buttons was pressed. */
  const [publishing, setPublishing] = useState(false);
  const messages = useRef<HTMLDivElement>(null);
  const contentId = useId();
  const detailsId = useId();

  useEffect(() => {
    if (!isDirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty]);

  const changeDetails = (change: Partial<Details>) => {
    setIsDirty(true);
    setDetails((current) => ({ ...current, ...change }));
  };
  const changeBody = (next: QuestionBody) => {
    setIsDirty(true);
    setBody(next);
  };

  const fail = (message: string | undefined, found: Problem[] = []) => {
    setError(found.length > 0 ? undefined : message);
    setProblems(found);
    messages.current?.scrollIntoView({ block: "center" });
  };

  const save = (publish: boolean) => {
    setPublishing(publish);
    startTransition(async () => {
      setError(undefined);
      setProblems([]);
      const tidy = tidyBody(body);
      const draft = {
        details: {
          ...details,
          score: details.score ?? 0,
          tags: details.tags.split(",").filter((tag) => tag.trim()),
        },
        body: tidy,
      };
      const parsed = questionInputSchema.safeParse(draft);
      if (!parsed.success) return fail(text.invalid);
      const missing = publish ? findProblems(tidy) : [];
      if (missing.length > 0) return fail(undefined, missing);
      const failed = () => ({ ok: false, error: form.failed }) as const;
      const saved = await destination
        .save({
          details: draft.details,
          // The editor's objects have no prototype, and React refuses to send those. These are copies.
          body: parsed.data.body,
        })
        .catch(failed);
      if (!saved.ok) return fail(saved.error);
      setIsDirty(false);
      if (publish) await destination.publish(saved.id).catch(failed);
      router.push(destination.pathAfter(saved.id));
    });
  };

  const { content, answerKey } = body;
  const isReading = content.type === "reading";
  return (
    <form
      method="post"
      noValidate
      // The page of an imported question leaves the form less room, so its own width decides.
      className="@container flex flex-col gap-8"
      onSubmit={(event) => {
        event.preventDefault();
        save(false);
      }}
    >
      <div className="grid items-start gap-8 @4xl:grid-cols-[1fr_20rem]">
        <section aria-labelledby={contentId} className="flex min-w-0 flex-col gap-5">
          <h2 id={contentId} className="text-lg font-bold">
            {text.content}
          </h2>
          <RichTextTools imagesAllowed={imagesAllowed}>
            <RichTextEditor
              isFirst
              label={isReading ? text.passage : text.prompt}
              initial={content.prompt}
              withBlanks={content.type === "fill_blank"}
              onChange={(prompt) => {
                setIsDirty(true);
                setBody((current) => ({
                  ...current,
                  content: { ...current.content, prompt },
                }));
              }}
            />
            {isReading ? (
              <Subquestions body={body} onChange={changeBody} />
            ) : (
              <AnswerEditor body={body as SimpleBody} onChange={changeBody} />
            )}
            <RichTextEditor
              label={text.explanation}
              hint={text.explanationHint}
              initial={answerKey.explanation ?? emptyRichText()}
              onChange={(explanation) => {
                setIsDirty(true);
                setBody((current) => ({
                  ...current,
                  answerKey: { ...current.answerKey, explanation },
                }));
              }}
            />
          </RichTextTools>
        </section>
        <section
          aria-labelledby={detailsId}
          className="flex flex-col gap-3 rounded-lg border bg-card p-4"
        >
          <h2 id={detailsId} className="text-lg font-bold">
            {text.details}
          </h2>
          <div className="grid grid-cols-2 gap-3">
            <Classification details={details} curriculum={curriculum} onChange={changeDetails} />
          </div>
          <FormField label={text.fields.difficulty}>
            {(control) => (
              <NativeSelect
                {...control}
                value={details.difficulty}
                onChange={(event) =>
                  changeDetails({ difficulty: event.target.value as Details["difficulty"] })
                }
              >
                {difficulties.map((difficulty) => (
                  <option key={difficulty} value={difficulty}>
                    {text.difficulties[difficulty]}
                  </option>
                ))}
              </NativeSelect>
            )}
          </FormField>
          {isReading && content.questions.length > 0 ? (
            <p className="text-sm">
              <span className="font-medium">
                {text.fields.score}: {totalScore(body, 0).toLocaleString("vi-VN")}
              </span>
              <span className="block text-muted-foreground">{text.fields.scoreFromParts}</span>
            </p>
          ) : (
            <DecimalInput
              label={text.fields.score}
              value={details.score}
              onChange={(score) => changeDetails({ score })}
            />
          )}
          <DecimalInput
            label={text.fields.minutes}
            value={details.estimatedSeconds === null ? null : details.estimatedSeconds / 60}
            onChange={(minutes) =>
              changeDetails({
                estimatedSeconds: minutes === null ? null : Math.round(minutes * 60),
              })
            }
          />
          <FormField label={text.fields.tags} hint={text.fields.tagsHint}>
            {(control) => (
              <Input
                {...control}
                autoComplete="off"
                value={details.tags}
                onChange={(event) => changeDetails({ tags: event.target.value })}
              />
            )}
          </FormField>
          <FormField label={text.fields.source} hint={text.fields.sourceHint}>
            {(control) => (
              <Input
                {...control}
                autoComplete="off"
                maxLength={200}
                value={details.source}
                onChange={(event) => changeDetails({ source: event.target.value })}
              />
            )}
          </FormField>
        </section>
      </div>
      <div ref={messages} className="flex flex-col gap-3 empty:hidden">
        {error && <Alert variant="error">{error}</Alert>}
        {problems.length > 0 && <ProblemList problems={problems} />}
      </div>
      <div className="flex flex-wrap gap-3">
        <SubmitButton pending={pending && !publishing} disabled={pending}>
          {form.save}
        </SubmitButton>
        <Button
          variant="outline"
          disabled={pending}
          pending={pending && publishing}
          onClick={() => save(true)}
        >
          {destination.publishLabel}
        </Button>
        <Link href={destination.pathAfter(null)} className={buttonVariants({ variant: "outline" })}>
          {form.cancel}
        </Link>
      </div>
    </form>
  );
}

type SubquestionsProps = { body: QuestionBody; onChange: (body: QuestionBody) => void };

/** The questions about a passage. Each is edited like a question of its own. */
function Subquestions({ body, onChange }: SubquestionsProps) {
  const text = getMessages().questions;
  const [newType, setNewType] = useState<SimpleQuestionType>("single_choice");
  const { content, answerKey } = body;
  if (content.type !== "reading" || answerKey.type !== "reading") return null;
  const { questions } = content;
  const { answers } = answerKey;

  const change = (id: string, next: SimpleBody) =>
    onChange({
      content: {
        ...content,
        questions: questions.map((child) =>
          child.id === id ? { ...child, content: next.content } : child,
        ),
      },
      answerKey: {
        ...answerKey,
        answers: answers.map((answer) => (answer.id === id ? { id, key: next.answerKey } : answer)),
      },
    });
  const setScore = (id: string, score: number | null) =>
    onChange({
      answerKey,
      content: {
        ...content,
        questions: questions.map((child) =>
          child.id === id ? { ...child, score: score ?? 0 } : child,
        ),
      },
    });
  const add = () => {
    const id = newPartId();
    const { content: childContent, answerKey: key } = startingBody(newType);
    onChange({
      content: { ...content, questions: [...questions, { id, score: 1, content: childContent }] },
      answerKey: { ...answerKey, answers: [...answers, { id, key }] },
    });
  };
  const remove = (id: string) =>
    onChange({
      content: { ...content, questions: questions.filter((child) => child.id !== id) },
      answerKey: { ...answerKey, answers: answers.filter((answer) => answer.id !== id) },
    });

  return (
    <section aria-label={text.editor.subquestions} className="flex flex-col gap-4">
      <h3 className="font-semibold">{text.editor.subquestions}</h3>
      {questions.map((child, index) => {
        const key = answers.find(({ id }) => id === child.id)?.key as SimpleKey;
        const childBody = { content: child.content, answerKey: key };
        return (
          <section
            key={child.id}
            aria-label={text.subquestion(index + 1)}
            className="flex flex-col gap-4 rounded-lg border bg-card p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h4 className="font-medium">
                {text.subquestion(index + 1)} · {text.types[child.content.type]}
              </h4>
              <Button variant="outline" size="sm" onClick={() => remove(child.id)}>
                {text.editor.removeSubquestion(index + 1)}
              </Button>
            </div>
            <RichTextEditor
              label={text.prompt}
              initial={child.content.prompt}
              compact
              withBlanks={child.content.type === "fill_blank"}
              onChange={(prompt) =>
                change(child.id, { ...childBody, content: { ...child.content, prompt } })
              }
            />
            <AnswerEditor body={childBody} onChange={(next) => change(child.id, next)} />
            <div className="max-w-40">
              <DecimalInput
                label={text.fields.score}
                value={child.score}
                onChange={(score) => setScore(child.id, score)}
              />
            </div>
          </section>
        );
      })}
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-64">
          <FormField label={text.editor.newSubquestionType}>
            {(control) => (
              <NativeSelect
                {...control}
                value={newType}
                onChange={(event) => setNewType(event.target.value as SimpleQuestionType)}
              >
                {simpleQuestionTypes.map((type) => (
                  <option key={type} value={type}>
                    {text.types[type]}
                  </option>
                ))}
              </NativeSelect>
            )}
          </FormField>
        </div>
        <Button variant="outline" disabled={questions.length >= MAX_PARTS} onClick={add}>
          <Plus aria-hidden className="size-4" />
          {text.editor.addSubquestion}
        </Button>
      </div>
    </section>
  );
}
