import {
  blankIds,
  type QuestionPart,
  type SimpleAnswer,
  type SimpleContent,
} from "@studyflow/question-schema";
import type { ReactNode } from "react";
import { RichContent } from "@/components/question/rich-content";
import { getMessages } from "@/lib/i18n";

const letter = (index: number) => String.fromCharCode(65 + index);

/** What a student answered, to read beside the question. */
export function GivenAnswer({
  content,
  answer,
}: {
  content: SimpleContent;
  answer: SimpleAnswer | null;
}) {
  const { questions, results } = getMessages();
  const nothing = <p className="text-muted-foreground">{results.noAnswer}</p>;
  if (!answer) return nothing;
  const written = (text: string): ReactNode =>
    text.trim() ? <p className="whitespace-pre-wrap wrap-anywhere">{text}</p> : nothing;
  const parts = (options: QuestionPart[], chosen: string[]) => (
    <ul className="flex flex-col gap-1">
      {options.map(
        ({ id, content: option }, index) =>
          chosen.includes(id) && (
            <li key={id} className="flex gap-3">
              <span className="font-medium">{letter(index)}.</span>
              <RichContent doc={option} className="flex-1" />
            </li>
          ),
      )}
    </ul>
  );
  switch (answer.type) {
    case "single_choice":
      return content.type === answer.type ? parts(content.options, [answer.optionId]) : nothing;
    case "multiple_choice":
      return content.type === answer.type ? parts(content.options, answer.optionIds) : nothing;
    case "true_false":
      return <p>{answer.value ? questions.true : questions.false}</p>;
    case "fill_blank":
      return (
        <ol className="list-inside list-decimal">
          {blankIds(content.prompt).map((id) => (
            <li key={id} className="wrap-anywhere">
              {answer.blanks.find((blank) => blank.id === id)?.text.trim() || results.noAnswer}
            </li>
          ))}
        </ol>
      );
    case "numeric": {
      const unit = content.type === answer.type ? content.unit : "";
      return written(answer.text.trim() && `${answer.text} ${unit}`.trim());
    }
    case "matching":
      if (content.type !== answer.type) return nothing;
      return (
        <ul className="flex flex-col gap-2">
          {content.left.map((left) => {
            const rightId = answer.pairs.find(({ leftId }) => leftId === left.id)?.rightId;
            const right = content.right.find(({ id }) => id === rightId);
            return (
              <li key={left.id} className="grid grid-cols-[1fr_auto_1fr] gap-3">
                <RichContent doc={left.content} />
                <span aria-label={questions.matches}>→</span>
                {right ? <RichContent doc={right.content} /> : results.noAnswer}
              </li>
            );
          })}
        </ul>
      );
    case "ordering":
      if (content.type !== answer.type) return nothing;
      return (
        <ol className="flex flex-col gap-1">
          {answer.order.map((id, index) => {
            const item = content.items.find((candidate) => candidate.id === id);
            return (
              item && (
                <li key={id} className="flex gap-3">
                  <span className="font-medium">{index + 1}.</span>
                  <RichContent doc={item.content} className="flex-1" />
                </li>
              )
            );
          })}
        </ol>
      );
    case "short_answer":
    case "essay":
      return written(answer.text);
  }
}
