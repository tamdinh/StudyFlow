"use client";

import {
  blankIds,
  emptyRichText,
  MAX_PARTS,
  newPartId,
  type QuestionPart,
  type RichText,
  type Scoring,
  type SimpleBody,
} from "@studyflow/question-schema";
import { ArrowDown, ArrowUp, Plus, X, type LucideIcon } from "lucide-react";
import { useId, type ReactNode } from "react";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { getMessages } from "@/lib/i18n";
import { DecimalInput } from "./decimal-input";
import { RichTextEditor } from "./rich-text-editor";

type AnswerEditorProps = { body: SimpleBody; onChange: (body: SimpleBody) => void };

const newPart = (): QuestionPart => ({ id: newPartId(), content: emptyRichText() });
const setContent = (parts: QuestionPart[], id: string, content: RichText) =>
  parts.map((part) => (part.id === id ? { id, content } : part));
const without = (parts: QuestionPart[], id: string) => parts.filter((part) => part.id !== id);

/** The part of a question that depends on its type: options, answers and how they are graded. */
export function AnswerEditor({ body, onChange }: AnswerEditorProps) {
  const { questions } = getMessages();
  const text = questions.editor;
  const { content, answerKey } = body;

  if (content.type === "single_choice" && answerKey.type === "single_choice") {
    const { correctOptionId } = answerKey;
    return (
      <OptionList
        type="radio"
        options={content.options}
        correct={correctOptionId ? [correctOptionId] : []}
        onChange={(options, [first = null]) =>
          onChange({
            content: { ...content, options },
            answerKey: { ...answerKey, correctOptionId: first },
          })
        }
      />
    );
  }
  if (content.type === "multiple_choice" && answerKey.type === "multiple_choice") {
    return (
      <>
        <OptionList
          type="checkbox"
          options={content.options}
          correct={answerKey.correctOptionIds}
          onChange={(options, correctOptionIds) =>
            onChange({
              content: { ...content, options },
              answerKey: { ...answerKey, correctOptionIds },
            })
          }
        />
        <PartialCredit
          scoring={answerKey.scoring}
          onChange={(scoring) => onChange({ content, answerKey: { ...answerKey, scoring } })}
        />
      </>
    );
  }
  if (content.type === "true_false" && answerKey.type === "true_false") {
    return (
      <TrueFalse
        correct={answerKey.correct}
        onChange={(correct) => onChange({ content, answerKey: { ...answerKey, correct } })}
      />
    );
  }
  if (content.type === "fill_blank" && answerKey.type === "fill_blank") {
    const ids = blankIds(content.prompt);
    const accepted = (id: string) => answerKey.blanks.find((blank) => blank.id === id)?.accepted;
    return (
      <>
        {ids.length === 0 && <p className="text-muted-foreground">{text.blanksHint}</p>}
        {ids.map((id, index) => (
          <FormField key={id} label={text.blankAnswers(index + 1)} hint={text.blankAnswersHint}>
            {(control) => (
              <Textarea
                {...control}
                rows={2}
                value={accepted(id)?.join("\n") ?? ""}
                onChange={(event) =>
                  onChange({
                    content,
                    answerKey: {
                      ...answerKey,
                      blanks: [
                        ...answerKey.blanks.filter((blank) => blank.id !== id),
                        { id, accepted: event.target.value.split("\n") },
                      ],
                    },
                  })
                }
              />
            )}
          </FormField>
        ))}
        {ids.length > 0 && (
          <Checkbox
            label={text.caseSensitive}
            checked={answerKey.caseSensitive}
            onChange={(caseSensitive) =>
              onChange({ content, answerKey: { ...answerKey, caseSensitive } })
            }
          />
        )}
        {ids.length > 1 && (
          <PartialCredit
            scoring={answerKey.scoring}
            onChange={(scoring) => onChange({ content, answerKey: { ...answerKey, scoring } })}
          />
        )}
      </>
    );
  }
  if (content.type === "numeric" && answerKey.type === "numeric") {
    return (
      <div className="grid gap-4 sm:grid-cols-3">
        <DecimalInput
          label={questions.correctAnswer}
          value={answerKey.value}
          onChange={(value) => onChange({ content, answerKey: { ...answerKey, value } })}
        />
        <DecimalInput
          label={text.tolerance}
          hint={text.toleranceHint}
          value={answerKey.tolerance}
          onChange={(tolerance) =>
            onChange({
              content,
              answerKey: { ...answerKey, tolerance: Math.abs(tolerance ?? 0) },
            })
          }
        />
        <FormField label={questions.unit} hint={questions.unitHint}>
          {(control) => (
            <Input
              {...control}
              maxLength={30}
              autoComplete="off"
              value={content.unit}
              onChange={(event) =>
                onChange({ content: { ...content, unit: event.target.value }, answerKey })
              }
            />
          )}
        </FormField>
      </div>
    );
  }
  if (content.type === "matching" && answerKey.type === "matching") {
    const { left, right } = content;
    const { pairs } = answerKey;
    // The right side is stored without its order, so rows come from the pairs.
    const rows = pairs.flatMap((pair) => {
      const a = left.find(({ id }) => id === pair.leftId);
      const b = right.find(({ id }) => id === pair.rightId);
      return a && b ? [{ left: a, right: b }] : [];
    });
    const update = (parts: { left?: QuestionPart[]; right?: QuestionPart[] }, next = pairs) =>
      onChange({ content: { ...content, ...parts }, answerKey: { ...answerKey, pairs: next } });
    return (
      <>
        <PartList
          legend={text.pairs}
          hint={text.pairsHint}
          addLabel={text.addPair}
          canAdd={rows.length < MAX_PARTS}
          onAdd={() => {
            const [a, b] = [newPart(), newPart()];
            update({ left: [...left, a], right: [...right, b] }, [
              ...pairs,
              { leftId: a.id, rightId: b.id },
            ]);
          }}
        >
          {rows.map((row, index) => (
            <li key={row.left.id} className="flex items-start gap-2">
              <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
                <RichTextEditor
                  compact
                  hideLabel
                  label={text.left(index + 1)}
                  initial={row.left.content}
                  onChange={(doc) => update({ left: setContent(left, row.left.id, doc) })}
                />
                <RichTextEditor
                  compact
                  hideLabel
                  label={text.right(index + 1)}
                  initial={row.right.content}
                  onChange={(doc) => update({ right: setContent(right, row.right.id, doc) })}
                />
              </div>
              <IconButton
                icon={X}
                label={text.removePair(index + 1)}
                onClick={() =>
                  update(
                    { left: without(left, row.left.id), right: without(right, row.right.id) },
                    pairs.filter(({ leftId }) => leftId !== row.left.id),
                  )
                }
              />
            </li>
          ))}
        </PartList>
        <PartialCredit
          scoring={answerKey.scoring}
          onChange={(scoring) => onChange({ content, answerKey: { ...answerKey, scoring } })}
        />
      </>
    );
  }
  if (content.type === "ordering" && answerKey.type === "ordering") {
    const { items } = content;
    const { order } = answerKey;
    const rows = order.flatMap((id) => items.filter((item) => item.id === id));
    const update = (nextItems: QuestionPart[], nextOrder = order) =>
      onChange({
        content: { ...content, items: nextItems },
        answerKey: { ...answerKey, order: nextOrder },
      });
    const swap = (index: number, other: number) => {
      const next = [...order];
      [next[index], next[other]] = [next[other]!, next[index]!];
      update(items, next);
    };
    return (
      <>
        <PartList
          legend={text.items}
          hint={text.itemsHint}
          addLabel={text.addItem}
          canAdd={rows.length < MAX_PARTS}
          onAdd={() => {
            const item = newPart();
            update([...items, item], [...order, item.id]);
          }}
        >
          {rows.map((item, index) => (
            <li key={item.id} className="flex items-start gap-2">
              <span className="w-6 pt-2.5 text-right font-medium">{index + 1}.</span>
              <div className="min-w-0 flex-1">
                <RichTextEditor
                  compact
                  hideLabel
                  label={text.item(index + 1)}
                  initial={item.content}
                  onChange={(doc) => update(setContent(items, item.id, doc))}
                />
              </div>
              <IconButton
                icon={ArrowUp}
                label={text.moveUp(index + 1)}
                disabled={index === 0}
                onClick={() => swap(index, index - 1)}
              />
              <IconButton
                icon={ArrowDown}
                label={text.moveDown(index + 1)}
                disabled={index === rows.length - 1}
                onClick={() => swap(index, index + 1)}
              />
              <IconButton
                icon={X}
                label={text.removeItem(index + 1)}
                onClick={() =>
                  update(
                    without(items, item.id),
                    order.filter((id) => id !== item.id),
                  )
                }
              />
            </li>
          ))}
        </PartList>
        <PartialCredit
          scoring={answerKey.scoring}
          onChange={(scoring) => onChange({ content, answerKey: { ...answerKey, scoring } })}
        />
      </>
    );
  }
  if (answerKey.type === "short_answer" || answerKey.type === "essay") {
    return (
      <RichTextEditor
        label={questions.sampleAnswer}
        hint={questions.explanationHint}
        initial={answerKey.sampleAnswer ?? emptyRichText()}
        onChange={(sampleAnswer) =>
          onChange({ content, answerKey: { ...answerKey, sampleAnswer } })
        }
      />
    );
  }
  return null;
}

type OptionListProps = {
  type: "radio" | "checkbox";
  options: QuestionPart[];
  correct: string[];
  onChange: (options: QuestionPart[], correct: string[]) => void;
};

function OptionList({ type, options, correct, onChange }: OptionListProps) {
  const text = getMessages().questions.editor;
  const name = useId();
  const choose = (id: string, isCorrect: boolean) => {
    if (type === "radio") return [id];
    return isCorrect ? [...correct, id] : correct.filter((other) => other !== id);
  };
  return (
    <PartList
      legend={text.options}
      addLabel={text.addOption}
      canAdd={options.length < MAX_PARTS}
      onAdd={() => onChange([...options, newPart()], correct)}
    >
      {options.map((option, index) => {
        const letter = String.fromCharCode(65 + index);
        return (
          <li key={option.id} className="flex items-start gap-2">
            <label className="flex h-11 items-center gap-2 font-medium">
              <input
                type={type}
                name={name}
                aria-label={text.markCorrect(letter)}
                title={text.markCorrect(letter)}
                className="size-5 accent-primary"
                checked={correct.includes(option.id)}
                onChange={(event) => onChange(options, choose(option.id, event.target.checked))}
              />
              {letter}.
            </label>
            <div className="min-w-0 flex-1">
              <RichTextEditor
                compact
                hideLabel
                label={text.option(letter)}
                initial={option.content}
                onChange={(doc) => onChange(setContent(options, option.id, doc), correct)}
              />
            </div>
            <IconButton
              icon={X}
              label={text.removeOption(letter)}
              onClick={() =>
                onChange(
                  without(options, option.id),
                  correct.filter((id) => id !== option.id),
                )
              }
            />
          </li>
        );
      })}
    </PartList>
  );
}

type PartListProps = {
  legend: string;
  hint?: string;
  addLabel: string;
  canAdd: boolean;
  onAdd: () => void;
  children: ReactNode;
};

function PartList({ legend, hint, addLabel, canAdd, onAdd, children }: PartListProps) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-3">
      <legend className="mb-1.5 text-sm font-medium">{legend}</legend>
      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
      <ul className="flex flex-col gap-3">{children}</ul>
      <Button variant="outline" size="sm" className="self-start" disabled={!canAdd} onClick={onAdd}>
        <Plus aria-hidden className="size-4" />
        {addLabel}
      </Button>
    </fieldset>
  );
}

type IconButtonProps = {
  icon: LucideIcon;
  label: string;
  disabled?: boolean;
  onClick: () => void;
};

function IconButton({ icon: Icon, label, disabled, onClick }: IconButtonProps) {
  return (
    <Button
      variant="outline"
      className="size-11 px-0"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon aria-hidden className="size-4" />
    </Button>
  );
}

function TrueFalse({
  correct,
  onChange,
}: {
  correct: boolean | null;
  onChange: (correct: boolean) => void;
}) {
  const { questions } = getMessages();
  const name = useId();
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium">{questions.correctAnswer}</legend>
      <div className="flex gap-6">
        {[true, false].map((value) => (
          <label key={String(value)} className="flex h-11 items-center gap-2">
            <input
              type="radio"
              name={name}
              className="size-5 accent-primary"
              checked={correct === value}
              onChange={() => onChange(value)}
            />
            {value ? questions.true : questions.false}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

type CheckboxProps = { label: string; checked: boolean; onChange: (checked: boolean) => void };

function Checkbox({ label, checked, onChange }: CheckboxProps) {
  return (
    <label className="flex items-center gap-2">
      <input
        type="checkbox"
        className="size-5 accent-primary"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      {label}
    </label>
  );
}

function PartialCredit({
  scoring,
  onChange,
}: {
  scoring: Scoring;
  onChange: (scoring: Scoring) => void;
}) {
  return (
    <Checkbox
      label={getMessages().questions.editor.partialCredit}
      checked={scoring === "partial"}
      onChange={(isPartial) => onChange(isPartial ? "partial" : "all_or_nothing")}
    />
  );
}
