"use client";

import {
  blankIds,
  parseDecimal,
  plainText,
  type QuestionContent,
  type QuestionPart,
  type SimpleAnswer,
  type SimpleContent,
  type StudentAnswer,
} from "@studyflow/question-schema";
import { ArrowDown, ArrowUp } from "lucide-react";
import type { ReactNode } from "react";
import { FormField } from "@/components/form-field";
import { RichContent } from "@/components/question/rich-content";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { getMessages } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type AnswerInputProps<Content, Answer> = {
  /** Keeps the radio buttons of different questions apart. */
  name: string;
  content: Content;
  answer: Answer | null;
  onChange: (answer: Answer | null) => void;
};

const letter = (index: number) => String.fromCharCode(65 + index);

/** A question with the controls to answer it. Never knows the right answer. */
export function QuestionInput({
  name,
  content,
  answer,
  onChange,
}: AnswerInputProps<QuestionContent, StudentAnswer>) {
  const { questions: text } = getMessages();
  if (content.type !== "reading") {
    return (
      <div className="flex flex-col gap-6">
        <RichContent doc={content.prompt} className="text-xl font-semibold sm:text-2xl" />
        <AnswerInput
          name={name}
          content={content}
          answer={answer?.type === "reading" ? null : answer}
          onChange={onChange}
        />
      </div>
    );
  }
  const answers = answer?.type === "reading" ? answer.answers : [];
  const change = (id: string, next: SimpleAnswer | null) => {
    const others = answers.filter((own) => own.id !== id);
    const all = next ? [...others, { id, answer: next }] : others;
    onChange(all.length > 0 ? { type: "reading", answers: all } : null);
  };
  return (
    <div className="flex flex-col gap-6">
      <RichContent doc={content.prompt} />
      {content.questions.map((child, index) => (
        <section
          key={child.id}
          aria-label={text.subquestion(index + 1)}
          className="flex flex-col gap-3 border-t pt-5"
        >
          <p className="text-sm font-medium text-muted-foreground">
            {text.subquestion(index + 1)} · {text.points(child.score)}
          </p>
          <RichContent doc={child.content.prompt} />
          <AnswerInput
            name={`${name}-${child.id}`}
            content={child.content}
            answer={answers.find(({ id }) => id === child.id)?.answer ?? null}
            onChange={(next) => change(child.id, next)}
          />
        </section>
      ))}
    </div>
  );
}

const DOTS = ["bg-choice-a", "bg-choice-b", "bg-choice-c", "bg-choice-d"];

/** An answer to tick. The radio button or checkbox lies, unseen, on the coloured letter. */
function Choice({
  type,
  name,
  index,
  checked,
  onChange,
  children,
}: {
  type: "radio" | "checkbox";
  name: string;
  index: number;
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label className="flex min-h-16 cursor-pointer items-center gap-3.5 rounded-md border-2 border-input bg-card px-4 py-2.5 text-lg font-semibold hover:bg-secondary has-checked:border-primary has-checked:bg-accent has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring">
      <span className="relative shrink-0">
        <input
          type={type}
          name={name}
          className="peer absolute inset-0 size-full cursor-pointer opacity-0"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span
          className={cn(
            "pointer-events-none relative grid size-10 place-items-center border-2 border-input text-base font-bold peer-checked:border-primary peer-checked:bg-primary peer-checked:text-primary-foreground",
            type === "radio" ? "rounded-full" : "rounded-lg",
            DOTS[index % DOTS.length],
          )}
        >
          {letter(index)}
        </span>
      </span>
      {children}
    </label>
  );
}

/** A radio button cannot be unchecked, and a wrong guess should not have to stay. */
function ClearButton({ onClear }: { onClear: () => void }) {
  return (
    <Button size="sm" variant="outline" className="self-start justify-self-start" onClick={onClear}>
      {getMessages().attempt.clear}
    </Button>
  );
}

function AnswerInput({
  name,
  content,
  answer,
  onChange,
}: AnswerInputProps<SimpleContent, SimpleAnswer>) {
  const { attempt: text, questions } = getMessages();
  switch (content.type) {
    case "single_choice":
      return (
        <fieldset className="grid gap-3 md:grid-cols-2">
          <legend className="sr-only">{text.answer}</legend>
          {content.options.map((option, index) => (
            <Choice
              key={option.id}
              type="radio"
              name={name}
              index={index}
              checked={answer?.type === content.type && answer.optionId === option.id}
              onChange={() => onChange({ type: content.type, optionId: option.id })}
            >
              <RichContent doc={option.content} className="flex-1" />
            </Choice>
          ))}
          {answer && <ClearButton onClear={() => onChange(null)} />}
        </fieldset>
      );
    case "multiple_choice": {
      const chosen = answer?.type === content.type ? answer.optionIds : [];
      return (
        <fieldset className="grid gap-3 md:grid-cols-2">
          <legend className="mb-2 text-sm text-muted-foreground">{text.chooseAll}</legend>
          {content.options.map((option, index) => (
            <Choice
              key={option.id}
              type="checkbox"
              name={name}
              index={index}
              checked={chosen.includes(option.id)}
              onChange={(checked) => {
                const optionIds = checked
                  ? [...chosen, option.id]
                  : chosen.filter((id) => id !== option.id);
                onChange(optionIds.length > 0 ? { type: content.type, optionIds } : null);
              }}
            >
              <RichContent doc={option.content} className="flex-1" />
            </Choice>
          ))}
        </fieldset>
      );
    }
    case "true_false":
      return (
        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="sr-only">{text.answer}</legend>
          {[true, false].map((value, index) => (
            <Choice
              key={String(value)}
              type="radio"
              name={name}
              index={index}
              checked={answer?.type === content.type && answer.value === value}
              onChange={() => onChange({ type: content.type, value })}
            >
              {value ? questions.true : questions.false}
            </Choice>
          ))}
          {answer && <ClearButton onClear={() => onChange(null)} />}
        </fieldset>
      );
    case "fill_blank": {
      const blanks = answer?.type === content.type ? answer.blanks : [];
      return (
        <div className="grid gap-4 sm:grid-cols-2">
          {blankIds(content.prompt).map((id, index) => (
            <FormField key={id} label={text.blank(index + 1)}>
              {(control) => (
                <Input
                  {...control}
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  maxLength={200}
                  value={blanks.find((blank) => blank.id === id)?.text ?? ""}
                  onChange={(event) =>
                    onChange({
                      type: content.type,
                      blanks: [
                        ...blanks.filter((blank) => blank.id !== id),
                        { id, text: event.target.value },
                      ],
                    })
                  }
                />
              )}
            </FormField>
          ))}
        </div>
      );
    }
    case "numeric": {
      const value = answer?.type === content.type ? answer.text : "";
      const isWrong = value.trim() !== "" && parseDecimal(value) === null;
      return (
        <div className="max-w-xs">
          <FormField
            label={content.unit ? `${text.number} (${content.unit})` : text.number}
            hint={text.numberHint}
            error={isWrong ? text.numberHint : undefined}
          >
            {(control) => (
              <Input
                {...control}
                inputMode="decimal"
                autoComplete="off"
                maxLength={40}
                value={value}
                onChange={(event) => onChange({ type: content.type, text: event.target.value })}
              />
            )}
          </FormField>
        </div>
      );
    }
    case "matching":
      return (
        <Matching
          left={content.left}
          right={content.right}
          pairs={answer?.type === content.type ? answer.pairs : []}
          onChange={(pairs) => onChange(pairs.length > 0 ? { type: content.type, pairs } : null)}
        />
      );
    case "ordering":
      return (
        <Ordering
          items={content.items}
          order={answer?.type === content.type ? answer.order : null}
          onChange={(order) => onChange({ type: content.type, order })}
        />
      );
    case "short_answer":
    case "essay":
      return (
        <FormField label={text.answer}>
          {(control) => (
            <Textarea
              {...control}
              rows={content.type === "essay" ? 12 : 3}
              maxLength={20_000}
              value={answer?.type === content.type ? answer.text : ""}
              onChange={(event) => onChange({ type: content.type, text: event.target.value })}
            />
          )}
        </FormField>
      );
  }
}

type Pair = { leftId: string; rightId: string };

/** The items on the right get letters, because a list to choose from cannot show formulas. */
function Matching({
  left,
  right,
  pairs,
  onChange,
}: {
  left: QuestionPart[];
  right: QuestionPart[];
  pairs: Pair[];
  onChange: (pairs: Pair[]) => void;
}) {
  const { attempt: text } = getMessages();
  return (
    <div className="grid items-start gap-6 md:grid-cols-2">
      <ol className="flex flex-col gap-3">
        {left.map(({ id, content }, index) => (
          <li key={id} className="flex flex-col gap-2 rounded-md border bg-background px-4 py-3">
            <div className="flex gap-3">
              <span className="font-medium">{index + 1}.</span>
              <RichContent doc={content} className="flex-1" />
            </div>
            <NativeSelect
              aria-label={text.match(index + 1)}
              value={pairs.find(({ leftId }) => leftId === id)?.rightId ?? ""}
              onChange={(event) => {
                const others = pairs.filter(({ leftId }) => leftId !== id);
                const rightId = event.target.value;
                onChange(rightId ? [...others, { leftId: id, rightId }] : others);
              }}
            >
              <option value="">{text.choose}</option>
              {right.map((item, position) => (
                <option key={item.id} value={item.id}>
                  {`${letter(position)}. ${plainText(item.content).slice(0, 60)}`}
                </option>
              ))}
            </NativeSelect>
          </li>
        ))}
      </ol>
      <ul className="flex flex-col gap-3">
        {right.map(({ id, content }, index) => (
          <li key={id} className="flex gap-3 rounded-md border bg-card px-4 py-3">
            <span className="font-medium">{letter(index)}.</span>
            <RichContent doc={content} className="flex-1" />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Until the student moves something or says the order is right, the question has no answer. */
function Ordering({
  items,
  order,
  onChange,
}: {
  items: QuestionPart[];
  order: string[] | null;
  onChange: (order: string[]) => void;
}) {
  const { attempt: text, questions } = getMessages();
  const current = order ?? items.map(({ id }) => id);
  const move = (index: number, step: -1 | 1) => {
    const next = [...current];
    [next[index], next[index + step]] = [next[index + step]!, next[index]!];
    onChange(next);
  };
  return (
    <div className="flex flex-col gap-3">
      {!order && <p className="text-sm text-muted-foreground">{text.orderHint}</p>}
      <ol className="flex flex-col gap-2">
        {current.map((id, index) => {
          const item = items.find((candidate) => candidate.id === id);
          if (!item) return null;
          return (
            <li
              key={id}
              className="flex items-start gap-3 rounded-md border bg-background px-4 py-2"
            >
              <span className="py-1.5 font-medium">{index + 1}.</span>
              <RichContent doc={item.content} className="flex-1 py-1.5" />
              <Button
                size="sm"
                variant="outline"
                aria-label={questions.editor.moveUp(index + 1)}
                disabled={index === 0}
                onClick={() => move(index, -1)}
              >
                <ArrowUp aria-hidden className="size-4" />
              </Button>
              <Button
                size="sm"
                variant="outline"
                aria-label={questions.editor.moveDown(index + 1)}
                disabled={index === current.length - 1}
                onClick={() => move(index, 1)}
              >
                <ArrowDown aria-hidden className="size-4" />
              </Button>
            </li>
          );
        })}
      </ol>
      {!order && (
        <Button
          size="sm"
          variant="outline"
          className="self-start"
          onClick={() => onChange(current)}
        >
          {text.keepOrder}
        </Button>
      )}
    </div>
  );
}
