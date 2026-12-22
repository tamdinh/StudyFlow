import type { AnswerKey, QuestionContent, QuestionPart } from "@studyflow/question-schema";
import { blankIds } from "@studyflow/question-schema";
import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { getMessages } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { RichContent } from "./rich-content";

type QuestionViewProps = {
  content: QuestionContent;
  /** Shows the correct answers and the explanation. Leave it out for a student. */
  answerKey?: AnswerKey;
};

const letter = (index: number) => String.fromCharCode(65 + index);
const formatNumber = (value: number) =>
  value.toLocaleString("vi-VN", { maximumFractionDigits: 20, useGrouping: false });

/** A question as text, with or without its answers. Taking an exam is a separate component. */
export function QuestionView({ content, answerKey }: QuestionViewProps) {
  return (
    <div className="flex flex-col gap-4">
      <RichContent doc={content.prompt} />
      <Answers content={content} answerKey={answerKey} />
      {answerKey?.explanation && (
        <Note label={getMessages().questions.explanation}>
          <RichContent doc={answerKey.explanation} />
        </Note>
      )}
    </div>
  );
}

function Note({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rounded-md border bg-accent/50 px-4 py-3">
      <p className="mb-1 text-sm font-medium text-accent-foreground">{label}</p>
      {children}
    </div>
  );
}

function Options({ options, correct }: { options: QuestionPart[]; correct: string[] }) {
  const { questions: text } = getMessages();
  return (
    <ol className="flex flex-col gap-2">
      {options.map(({ id, content }, index) => {
        const isCorrect = correct.includes(id);
        return (
          <li
            key={id}
            className={cn(
              "flex items-start gap-3 rounded-md border bg-background px-3 py-2",
              isCorrect && "border-success bg-success/5",
            )}
          >
            <span className="font-medium">{letter(index)}.</span>
            <RichContent doc={content} className="flex-1" />
            {isCorrect && <CorrectMark label={text.correct} />}
          </li>
        );
      })}
    </ol>
  );
}

function CorrectMark({ label }: { label: string }) {
  return (
    <span className="flex shrink-0 items-center gap-1 text-sm font-medium text-success">
      <Check aria-hidden className="size-4" />
      {label}
    </span>
  );
}

function Answers({ content, answerKey }: QuestionViewProps) {
  const { questions: text } = getMessages();
  switch (content.type) {
    case "single_choice":
      return (
        <Options
          options={content.options}
          correct={
            answerKey?.type === "single_choice" && answerKey.correctOptionId
              ? [answerKey.correctOptionId]
              : []
          }
        />
      );
    case "multiple_choice":
      return (
        <Options
          options={content.options}
          correct={answerKey?.type === "multiple_choice" ? answerKey.correctOptionIds : []}
        />
      );
    case "true_false":
      return (
        <ul className="flex gap-3">
          {[true, false].map((value) => {
            const isCorrect = answerKey?.type === "true_false" && answerKey.correct === value;
            return (
              <li
                key={String(value)}
                className={cn(
                  "flex items-center gap-3 rounded-md border bg-background px-4 py-2",
                  isCorrect && "border-success bg-success/5",
                )}
              >
                {value ? text.true : text.false}
                {isCorrect && <CorrectMark label={text.correct} />}
              </li>
            );
          })}
        </ul>
      );
    case "fill_blank":
      if (answerKey?.type !== "fill_blank") return null;
      return (
        <Note label={text.acceptedAnswers}>
          <ol className="list-inside list-decimal">
            {blankIds(content.prompt).map((id) => (
              <li key={id}>
                {answerKey.blanks.find((blank) => blank.id === id)?.accepted.join(" / ") ||
                  text.noAnswerYet}
              </li>
            ))}
          </ol>
        </Note>
      );
    case "numeric":
      if (answerKey?.type !== "numeric") {
        return content.unit ? (
          <p className="text-muted-foreground">
            {text.unit}: {content.unit}
          </p>
        ) : null;
      }
      return (
        <Note label={text.correctAnswer}>
          {answerKey.value === null
            ? text.noAnswerYet
            : `${formatNumber(answerKey.value)} ${content.unit}`.trim()}
          {answerKey.tolerance > 0 && ` (± ${formatNumber(answerKey.tolerance)})`}
        </Note>
      );
    case "matching": {
      if (answerKey?.type !== "matching") {
        return (
          <div className="grid gap-4 sm:grid-cols-2">
            {[content.left, content.right].map((parts, column) => (
              <ul key={column} className="flex flex-col gap-2">
                {parts.map((part) => (
                  <li key={part.id} className="rounded-md border bg-background px-3 py-2">
                    <RichContent doc={part.content} />
                  </li>
                ))}
              </ul>
            ))}
          </div>
        );
      }
      return (
        <ul className="flex flex-col gap-2">
          {content.left.map((left) => {
            const pair = answerKey.pairs.find(({ leftId }) => leftId === left.id);
            const right = content.right.find(({ id }) => id === pair?.rightId);
            return (
              <li
                key={left.id}
                className="grid grid-cols-[1fr_auto_1fr] items-start gap-3 rounded-md border bg-background px-3 py-2"
              >
                <RichContent doc={left.content} />
                <span aria-label={text.matches}>→</span>
                {right ? <RichContent doc={right.content} /> : text.noAnswerYet}
              </li>
            );
          })}
        </ul>
      );
    }
    case "ordering": {
      const order = answerKey?.type === "ordering" ? answerKey.order : null;
      const items = order
        ? order.flatMap((id) => content.items.filter((item) => item.id === id))
        : content.items;
      const List = order ? "ol" : "ul";
      return (
        <List className="flex flex-col gap-2">
          {items.map((item, index) => (
            <li key={item.id} className="flex gap-3 rounded-md border bg-background px-3 py-2">
              {order && <span className="font-medium">{index + 1}.</span>}
              <RichContent doc={item.content} className="flex-1" />
            </li>
          ))}
        </List>
      );
    }
    case "short_answer":
    case "essay":
      if (answerKey?.type !== content.type || !answerKey.sampleAnswer) return null;
      return (
        <Note label={text.sampleAnswer}>
          <RichContent doc={answerKey.sampleAnswer} />
        </Note>
      );
    case "reading":
      return (
        <ol className="flex flex-col gap-6">
          {content.questions.map((child, index) => (
            <li key={child.id} className="flex flex-col gap-2 border-t pt-4">
              <p className="text-sm font-medium text-muted-foreground">
                {text.subquestion(index + 1)} · {text.points(child.score)}
              </p>
              <QuestionView
                content={child.content}
                answerKey={
                  answerKey?.type === "reading"
                    ? answerKey.answers.find(({ id }) => id === child.id)?.key
                    : undefined
                }
              />
            </li>
          ))}
        </ol>
      );
  }
}
