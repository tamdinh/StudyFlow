"use client";

import { isAnswered, type QuestionContent, type StudentAnswer } from "@studyflow/question-schema";
import { Flag } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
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
  disabled = false,
}: ExamViewProps) {
  const { attempt: text, questions: questionText } = getMessages();
  const [index, setIndex] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const hasMoved = useRef(false);
  const question = questions[index]!;
  const state = answers[question.id] ?? nothing;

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
    <>
      <header className="sticky top-0 z-10 border-b bg-card">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3 sm:px-6">
          <h1 className="min-w-0 flex-1 truncate font-semibold">{title}</h1>
          {status}
          {finish}
        </div>
      </header>
      <main className="mx-auto grid w-full max-w-5xl items-start gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[1fr_16rem]">
        <div className="flex min-w-0 flex-col gap-4">
          {notice}
          <fieldset disabled={disabled} className="min-w-0">
            <section
              aria-labelledby="question"
              className="flex min-w-0 flex-col gap-5 rounded-lg border bg-card p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  {question.sectionTitle && (
                    <p className="text-sm font-medium text-accent-foreground">
                      {question.sectionTitle}
                    </p>
                  )}
                  <h2
                    id="question"
                    ref={heading}
                    tabIndex={-1}
                    className="text-lg font-semibold outline-none"
                  >
                    {text.question(index + 1, questions.length)}
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    {questionText.points(question.maxScore)}
                  </p>
                </div>
                <label className="flex items-center gap-2 py-1 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={state.markedForReview}
                    onChange={(event) =>
                      onChange(question.id, { ...state, markedForReview: event.target.checked })
                    }
                  />
                  {text.mark}
                </label>
              </div>
              <QuestionInput
                key={question.id}
                name={question.id}
                content={question.content}
                answer={state.answer}
                onChange={(answer) => onChange(question.id, { ...state, answer })}
              />
            </section>
          </fieldset>
          <div className="flex justify-between gap-3">
            <Button variant="outline" disabled={index === 0} onClick={() => goTo(index - 1)}>
              {text.previous}
            </Button>
            <Button
              variant="outline"
              disabled={index === questions.length - 1}
              onClick={() => goTo(index + 1)}
            >
              {text.next}
            </Button>
          </div>
        </div>
        <nav aria-label={text.navigator} className="rounded-lg border bg-card p-4">
          <p className="mb-3 text-sm font-medium">{text.navigator}</p>
          <ol className="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-2">
            {questions.map(({ id, content }, position) => {
              const own = answers[id] ?? nothing;
              const done = isAnswered(content, own.answer);
              return (
                <li key={id}>
                  <button
                    type="button"
                    aria-current={position === index ? "step" : undefined}
                    aria-label={[
                      text.goTo(position + 1),
                      done ? text.answered : text.unanswered,
                      own.markedForReview && text.marked,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                    onClick={() => goTo(position)}
                    className={cn(
                      "relative h-11 w-full rounded-md border bg-background text-sm font-medium outline-none hover:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-[current]:border-2 aria-[current]:border-primary",
                      done && "bg-primary text-primary-foreground aria-[current]:border-foreground",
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
        </nav>
      </main>
    </>
  );
}
