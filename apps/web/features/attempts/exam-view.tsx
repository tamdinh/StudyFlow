"use client";

import {
  hasTranslations,
  isAnswered,
  type QuestionContent,
  type StudentAnswer,
} from "@studyflow/question-schema";
import { Flag } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Mascot } from "@/components/brand/mascot";
import { LanguageView } from "@/components/question/language-view";
import { Button } from "@/components/ui/button";
import { getMessages } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { QuestionInput } from "./answer-input";

export type ExamViewQuestion = {
  id: string;
  sectionTitle: string | null;
  maxScore: number;
  content: QuestionContent;
};
export type AnswerState = { answer: StudentAnswer | null; markedForReview: boolean };

type ExamViewProps = {
  title: string;
  questions: ExamViewQuestion[];
  answers: Record<string, AnswerState>;
  onChange: (questionId: string, next: AnswerState) => void;
  /** The clock, and how saving goes. */
  status?: ReactNode;
  /** Above the question, such as a warning. */
  notice?: ReactNode;
  /** The button that hands it in, or that closes a preview. */
  finish: ReactNode;
  /** In the place of "next" on the last question. */
  lastStep?: ReactNode;
  disabled?: boolean;
};

const nothing: AnswerState = { answer: null, markedForReview: false };

/** One question at a time, with a list to jump between them. Knows nothing about saving. */
export function ExamView({
  title,
  questions,
  answers,
  onChange,
  status,
  notice,
  finish,
  lastStep,
  disabled = false,
}: ExamViewProps) {
  const { attempt: text, questions: questionText } = getMessages();
  const [index, setIndex] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const hasMoved = useRef(false);
  const question = questions[index]!;
  const state = answers[question.id] ?? nothing;
  const isLast = index === questions.length - 1;
  const done = questions.filter(({ id, content }) =>
    isAnswered(content, answers[id]?.answer ?? null),
  ).length;

  // Whoever uses a keyboard or a screen reader starts at the top of the new question.
  useEffect(() => {
    if (hasMoved.current) heading.current?.focus();
  }, [index]);
  const goTo = (next: number) => {
    hasMoved.current = true;
    setIndex(next);
    window.scrollTo({ top: 0 });
  };

  return (
    <div className="min-h-dvh bg-grid-paper">
      <header className="sticky top-0 z-10 border-b bg-card">
        <div className="flex w-full flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3 sm:px-6 lg:px-8">
          <h1 className="min-w-0 flex-1 truncate text-xl font-extrabold sm:text-2xl">{title}</h1>
          <div className="flex items-center gap-4">
            {status}
            {finish}
          </div>
        </div>
      </header>
      <main className="grid w-full items-start gap-6 px-4 py-6 sm:px-6 sm:py-8 lg:grid-cols-[minmax(0,1fr)_18rem] lg:px-8">
        <div className="flex min-w-0 flex-col gap-4">
          {notice}
          <div className="flex flex-col gap-6 rounded-xl border bg-card p-5 sm:min-h-[35rem] sm:p-10">
            <fieldset disabled={disabled} className="min-w-0">
              <section aria-labelledby="question" className="flex min-w-0 flex-col gap-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    {question.sectionTitle && (
                      <p className="text-sm font-semibold text-muted-foreground">
                        {question.sectionTitle}
                      </p>
                    )}
                    <h2
                      id="question"
                      ref={heading}
                      tabIndex={-1}
                      className="text-xl font-bold text-primary outline-none"
                    >
                      {text.question(index + 1, questions.length)}
                    </h2>
                    <p className="text-muted-foreground">
                      {questionText.points(question.maxScore)}
                    </p>
                  </div>
                  <label className="flex min-h-11 items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="size-5 accent-primary"
                      checked={state.markedForReview}
                      onChange={(event) =>
                        onChange(question.id, { ...state, markedForReview: event.target.checked })
                      }
                    />
                    {text.mark}
                  </label>
                </div>
                <LanguageView translated={hasTranslations(question.content)}>
                  <QuestionInput
                    key={question.id}
                    name={question.id}
                    content={question.content}
                    answer={state.answer}
                    onChange={(answer) => onChange(question.id, { ...state, answer })}
                  />
                </LanguageView>
              </section>
            </fieldset>
            <div className="mt-auto flex flex-wrap items-start justify-between gap-3 pt-2">
              <Button
                variant="outline"
                className={cn(index === 0 && "invisible")}
                disabled={index === 0}
                onClick={() => goTo(index - 1)}
              >
                {text.previous}
              </Button>
              {isLast ? lastStep : <Button onClick={() => goTo(index + 1)}>{text.next}</Button>}
            </div>
          </div>
        </div>
        <nav
          aria-label={text.navigator}
          className="flex flex-col gap-4 rounded-lg border bg-card p-5"
        >
          <p className="font-bold">{text.progress(done, questions.length)}</p>
          <ol className="grid grid-cols-6 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(3.25rem,1fr))] lg:grid-cols-4">
            {questions.map(({ id, content }, position) => {
              const own = answers[id] ?? nothing;
              const isDone = isAnswered(content, own.answer);
              return (
                <li key={id}>
                  <button
                    type="button"
                    aria-current={position === index ? "step" : undefined}
                    aria-label={[
                      text.goTo(position + 1),
                      isDone ? text.answered : text.unanswered,
                      own.markedForReview && text.marked,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                    onClick={() => goTo(position)}
                    className={cn(
                      "relative aspect-square max-h-14 w-full rounded-md border-2 border-input bg-card font-bold aria-[current]:border-primary aria-[current]:ring-3 aria-[current]:ring-primary aria-[current]:ring-offset-2",
                      isDone && "border-primary bg-primary text-primary-foreground",
                    )}
                  >
                    {position + 1}
                    {own.markedForReview && (
                      <Flag
                        aria-hidden
                        className="absolute top-1 right-1 size-3 fill-current stroke-current"
                      />
                    )}
                  </button>
                </li>
              );
            })}
          </ol>
          <div className="flex items-center gap-3 pt-1">
            <Mascot className="w-16" />
            <p className="font-bold">{text.cheer(questions.length - done, questions.length)}</p>
          </div>
        </nav>
      </main>
    </div>
  );
}
