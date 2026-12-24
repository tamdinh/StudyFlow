"use client";

import {
  answersOf,
  excerpt,
  findProblems,
  letterOf,
  parseDecimal,
  readAnswer,
  sameAnswers,
  withAnswers,
  blankIds,
  type SimpleContent,
} from "@studyflow/question-schema";
import Link from "next/link";
import { useEffect, useRef, useState, useTransition, type KeyboardEvent } from "react";
import { ConfirmAction } from "@/components/confirm-action";
import { Excerpt } from "@/components/question/excerpt";
import { QuestionView } from "@/components/question/question-view";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { parseAnswerText } from "@/lib/answer-text";
import { getMessages } from "@/lib/i18n";
import type { AnswerChange } from "@/lib/import-schemas";
import { cn } from "@/lib/utils";
import type { AnswerFile, SheetRow } from "@/services/imports/answers";
import { approveFoundQuestionsAction, saveAnswersAction } from "./actions";
import { AnswerFileBox } from "./answer-file";
import { DocumentWorkspace } from "./document-workspace";
import { matchByNumber } from "./match-answers";
import type { SourcePageData } from "./source-page";

/** What the file of answers says about one line. `answers` is null when it does not fit. */
type Suggestion = {
  answers: string[] | null;
  written: string;
  explanation: string | null;
  checked: boolean;
};

type AnswerSheetProps = {
  importId: string;
  pages: SourcePageData[];
  rows: SheetRow[];
  file: AnswerFile | null;
  /** False when the server has nowhere to store files. */
  canUpload: boolean;
};

const hasText = (answers: string[]) => answers.some((answer) => answer.trim() !== "");
const isTypedInTheEditor = ({ type }: SimpleContent) => type === "matching" || type === "ordering";

/** Every question of a document on one side with its answer, and the document on the other. */
export function AnswerSheet({ importId, pages, rows, file, canUpload }: AnswerSheetProps) {
  const text = getMessages().imports.sheet;
  const form = getMessages().form;
  /** What the owner typed or chose and has not saved. */
  const [edits, setEdits] = useState<Record<string, string[]>>({});
  const [refused, setRefused] = useState<string[]>([]);
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();
  const [selected, setSelected] = useState<string>();
  const [turnedTo, setTurnedTo] = useState<number>();
  const [pending, startTransition] = useTransition();
  const list = useRef<HTMLOListElement>(null);

  const { byKey: fromFile, unmatched } = matchByNumber(
    rows,
    file?.status === "ready" ? file.answers : [],
  );
  const lines = rows.map((row) => {
    const saved = answersOf(row.body);
    const found = fromFile.get(row.key);
    const suggestion: Suggestion | undefined = found && {
      answers: readAnswer(row.body.content, found.answer),
      written: found.answer,
      explanation: found.explanation,
      checked: found.checked,
    };
    // The file fills in what is empty. What is there already is only replaced on request.
    const filled = !row.isLocked && saved.length === 0 ? suggestion?.answers : undefined;
    const answers = edits[row.key] ?? filled ?? saved;
    const given = hasText(answers) ? answers : [];
    const next = withAnswers(row.body, given);
    return {
      row,
      saved,
      suggestion,
      answers,
      isChanged: !row.isLocked && !sameAnswers(given, saved),
      isFromFile: !!suggestion?.answers && sameAnswers(given, suggestion.answers),
      /** Null for answers that the question cannot have, such as one gap of two filled in. */
      next,
      isAnswered: isTypedInTheEditor(row.body.content)
        ? !findProblems(row.body).some(({ code }) => code === "noCorrectAnswer")
        : given.length > 0,
    };
  });
  type SheetLine = (typeof lines)[number];
  const changed = lines.filter(({ isChanged }) => isChanged);
  const done = lines.filter(({ isAnswered }) => isAnswered).length;

  // A question can be approved when every line of it has what it needs.
  const pendingLines = lines.filter(({ row }) => row.status === "pending");
  const ready = [...new Set(pendingLines.map(({ row }) => row.foundId))].filter((foundId) =>
    pendingLines
      .filter(({ row }) => row.foundId === foundId)
      .every(
        ({ row, next, isAnswered }) =>
          !!next &&
          findProblems(next).length === 0 &&
          (isAnswered || row.body.content.type === "essay"),
      ),
  );
  const doubtful = pendingLines.filter(
    ({ row }) => row.isDoubtful && ready.includes(row.foundId),
  ).length;

  const isDirty = changed.length > 0;
  useEffect(() => {
    if (!isDirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty]);

  const set = (key: string, answers: string[]) => {
    setEdits((current) => ({ ...current, [key]: answers }));
    setRefused((current) => current.filter((other) => other !== key));
    setNotice(undefined);
  };

  const select = (key: string) => {
    setSelected(key);
    setTurnedTo(undefined);
  };
  const focusAfter = (key: string) => {
    const controls = [...(list.current?.querySelectorAll<HTMLElement>("li[data-row]") ?? [])];
    const following = controls[controls.findIndex((item) => item.dataset["row"] === key) + 1];
    following?.querySelector<HTMLElement>("[data-answer]")?.focus();
  };

  const fill = (pasted: string) => {
    const found = parseAnswerText(pasted);
    if (!found) return setNotice(text.nothingRead);
    const filled: Record<string, string[]> = {};
    const failed: string[] = [];
    const put = (line: SheetLine, written: string) => {
      const answers = line.row.isLocked ? null : readAnswer(line.row.body.content, written);
      if (answers) filled[line.row.key] = answers;
      else failed.push(line.row.label);
    };
    if ("letters" in found) {
      // In order, for the questions that a letter can answer.
      const choices = lines.filter(({ row }) =>
        ["single_choice", "multiple_choice", "true_false"].includes(row.body.content.type),
      );
      found.letters.slice(0, choices.length).forEach((letter, at) => put(choices[at]!, letter));
    } else {
      const { byKey, unmatched: unknown } = matchByNumber(rows, found.numbered);
      for (const line of lines) {
        const own = byKey.get(line.row.key);
        if (own) put(line, own.answer);
      }
      failed.push(...unknown);
    }
    setEdits((current) => ({ ...current, ...filled }));
    setRefused([]);
    setNotice(
      [
        text.filled(Object.keys(filled).length),
        failed.length > 0 ? text.notFilled(failed.join(", ")) : "",
      ]
        .filter(Boolean)
        .join(" "),
    );
  };

  /** False when not everything could be saved. */
  const save = async () => {
    setError(undefined);
    if (changed.length === 0) return true;
    const changes: AnswerChange[] = changed.map(({ row, answers, suggestion, isFromFile }) => ({
      foundId: row.foundId,
      part: row.part,
      answers: hasText(answers) ? answers.map((answer) => answer.trim()) : [],
      explanation: isFromFile ? (suggestion?.explanation ?? undefined) : undefined,
    }));
    const result = await saveAnswersAction(importId, changes).catch(
      () => ({ ok: false, error: form.requestFailed }) as const,
    );
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    setRefused(result.refused);
    setEdits((current) =>
      Object.fromEntries(Object.entries(current).filter(([key]) => result.refused.includes(key))),
    );
    setNotice(text.saved(result.saved));
    return result.refused.length === 0;
  };

  const current = lines.find(({ row }) => row.key === selected)?.row ?? rows[0];
  return (
    <DocumentWorkspace
      importId={importId}
      pages={pages}
      pageNumber={turnedTo ?? current?.pageNumber ?? null}
      onTurn={setTurnedTo}
      region={current?.region ?? null}
      regionPage={current?.pageNumber ?? null}
      spots={(page) =>
        rows.flatMap((row) =>
          row.pageNumber === page && row.region && !row.part
            ? [{ id: row.key, label: row.label, region: row.region }]
            : [],
        )
      }
      onPick={(key) => {
        select(key);
        list.current
          ?.querySelector(`li[data-row="${CSS.escape(key)}"] [data-answer]`)
          ?.scrollIntoView({ block: "center" });
      }}
      documentLast
    >
      {canUpload && (
        <AnswerFileBox
          importId={importId}
          file={file}
          matched={fromFile.size}
          unmatched={unmatched}
        />
      )}
      <PasteAnswers onFill={fill} />
      {lines.some(({ isChanged, isFromFile }) => isChanged && isFromFile) && (
        <Alert variant="warning">{text.check}</Alert>
      )}
      <p className="font-bold">{text.progress(done, lines.length)}</p>
      <ol ref={list} aria-label={text.questions} className="flex flex-col gap-3">
        {lines.map((line) => (
          <Line
            key={line.row.key}
            importId={importId}
            {...line}
            isSelected={line.row.key === selected}
            isRefused={refused.includes(line.row.key)}
            onSelect={() => select(line.row.key)}
            onChange={(answers) => set(line.row.key, answers)}
            onDone={() => focusAfter(line.row.key)}
          />
        ))}
      </ol>
      {/* Above the bar that a phone has at the bottom. */}
      <div className="sticky bottom-0 z-10 flex flex-col gap-2 rounded-lg border-2 border-primary bg-card p-3 max-md:bottom-22">
        {notice && <Alert>{notice}</Alert>}
        {error && <Alert variant="error">{error}</Alert>}
        <div className="flex flex-wrap items-center gap-3">
          <p className="mr-auto text-sm font-semibold max-sm:w-full">
            {text.unsaved(changed.length)}
          </p>
          <Button
            disabled={pending || changed.length === 0}
            onClick={() => startTransition(async () => void (await save()))}
          >
            {text.save}
          </Button>
          {ready.length > 0 && (
            <ConfirmAction
              variant="default"
              label={text.saveAndApprove(ready.length)}
              title={text.approveTitle(ready.length)}
              hint={text.approveHint(doubtful)}
              action={async () => {
                if (!(await save())) return { ok: false, error: text.refused };
                return approveFoundQuestionsAction(importId, ready);
              }}
            />
          )}
        </div>
      </div>
    </DocumentWorkspace>
  );
}

function PasteAnswers({ onFill }: { onFill: (pasted: string) => void }) {
  const text = getMessages().imports.sheet;
  const [pasted, setPasted] = useState("");
  return (
    <details className="rounded-lg border bg-card px-4">
      <summary className="flex min-h-12 cursor-pointer items-center font-bold text-primary">
        {text.paste}
      </summary>
      <div className="flex flex-col gap-2 pb-4">
        <p id="paste-hint" className="text-sm text-muted-foreground">
          {text.pasteHint}
        </p>
        <Textarea
          rows={5}
          aria-label={text.pasteField}
          aria-describedby="paste-hint"
          value={pasted}
          onChange={(event) => setPasted(event.target.value)}
        />
        <Button
          variant="outline"
          className="self-start"
          disabled={!pasted.trim()}
          onClick={() => onFill(pasted)}
        >
          {text.fill}
        </Button>
      </div>
    </details>
  );
}

type LineProps = {
  importId: string;
  row: SheetRow;
  saved: string[];
  suggestion: Suggestion | undefined;
  answers: string[];
  isChanged: boolean;
  isFromFile: boolean;
  isAnswered: boolean;
  isSelected: boolean;
  isRefused: boolean;
  onSelect: () => void;
  onChange: (answers: string[]) => void;
  /** The answer is complete: on to the next line. */
  onDone: () => void;
};

function Line(props: LineProps) {
  const { row, saved, suggestion, answers, isChanged, isFromFile, isAnswered } = props;
  const { isSelected, isRefused, onSelect, onChange, onDone, importId } = props;
  const { imports, questions } = getMessages();
  const text = imports.sheet;
  const { content } = row.body;
  const [isOpen, setOpen] = useState(false);
  const isSuggested = isChanged && isFromFile;

  /** Letters choose an option, "Đ" and "S" say true or false, without reaching for the mouse. */
  const onKeyDown = (event: KeyboardEvent<HTMLLIElement>) => {
    const target = event.target as HTMLElement;
    if (row.isLocked || event.ctrlKey || event.metaKey || event.altKey) return;
    if (target instanceof HTMLInputElement) {
      if (event.key === "Enter") onDone();
      return;
    }
    if (target instanceof HTMLTextAreaElement) return;
    const key = event.key.toLowerCase();
    if (content.type === "true_false" && ["đ", "d", "s"].includes(key)) {
      event.preventDefault();
      onChange([String(key !== "s")]);
      onDone();
    } else if ("options" in content && /^[a-z]$/.test(key)) {
      const index = key.charCodeAt(0) - 97;
      if (index >= content.options.length) return;
      event.preventDefault();
      choose(letterOf(index));
      if (content.type === "single_choice") onDone();
    }
  };
  const choose = (letter: string) => {
    const isChosen = answers.includes(letter);
    if (content.type === "single_choice") onChange(isChosen ? [] : [letter]);
    else {
      onChange(isChosen ? answers.filter((a) => a !== letter) : [...answers, letter].sort());
    }
  };

  const first = answers[0]?.trim() ?? "";
  const isWritten = content.type === "numeric" || content.type === "short_answer";
  const isNumber =
    isWritten &&
    parseDecimal(
      content.type === "numeric" && content.unit && first.endsWith(content.unit)
        ? first.slice(0, -content.unit.length)
        : first,
    ) !== null;

  return (
    <li
      data-row={row.key}
      aria-label={text.question(row.label)}
      onKeyDown={onKeyDown}
      onFocus={onSelect}
      className={cn(
        "flex flex-col gap-3 rounded-lg border-2 bg-card p-3",
        isSelected && "border-primary",
        isSuggested && "border-warning bg-warning/30",
        isRefused && "border-destructive",
      )}
    >
      <div className="flex items-start gap-3">
        <Button
          size="sm"
          variant="outline"
          className="min-w-12 px-2"
          aria-label={text.show(row.label)}
          aria-expanded={isOpen}
          onClick={() => {
            setOpen(!isOpen);
            onSelect();
          }}
        >
          {row.label}
        </Button>
        <p className="line-clamp-2 min-w-0 flex-1 wrap-anywhere">
          <Excerpt parts={excerpt(content.prompt)} />
        </p>
        {row.status === "approved" && (
          <span className="shrink-0 text-sm font-semibold text-success">{text.approved}</span>
        )}
      </div>
      {isOpen && (
        <div className="rounded-md border bg-background p-3">
          <QuestionView content={content} />
        </div>
      )}
      {isTypedInTheEditor(content) ? (
        <p className="text-sm">
          {text.inEditor}{" "}
          <Link
            className="font-semibold text-primary underline"
            href={
              row.status === "approved"
                ? `/questions/${row.questionId}/edit`
                : `/imports/${importId}/questions/${row.foundId}`
            }
          >
            {text.editQuestion}
          </Link>
        </p>
      ) : row.isLocked ? (
        <p className="text-sm">
          {text.locked}{" "}
          <Link
            className="font-semibold text-primary underline"
            href={`/questions/${row.questionId}`}
          >
            {text.editQuestion}
          </Link>
        </p>
      ) : (
        <AnswerInput
          label={row.label}
          content={content}
          answers={answers}
          onChange={onChange}
          onChoose={choose}
        />
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        {!isAnswered && !isTypedInTheEditor(content) && content.type !== "essay" && (
          <span className="font-semibold text-pen">{text.missing}</span>
        )}
        {isWritten && first && <span>{isNumber ? text.auto : text.byHand}</span>}
        {content.type === "essay" && <span>{text.byHand}</span>}
        {isSuggested && <span className="font-semibold">{text.fromFile}</span>}
        {isChanged && !isSuggested && <span className="font-semibold">{text.changed}</span>}
        {isSuggested && !suggestion!.checked && <span>{text.unchecked}</span>}
        {suggestion && !isFromFile && !row.isLocked && (
          <span className="flex flex-wrap items-center gap-2">
            <span className="wrap-anywhere">{text.fileSays(suggestion.written)}</span>
            {suggestion.answers && (
              <Button size="sm" variant="outline" onClick={() => onChange(suggestion.answers!)}>
                {text.use}
              </Button>
            )}
          </span>
        )}
        {row.isDoubtful && <span className="text-muted-foreground">{text.compare}</span>}
        {isRefused && (
          <span role="alert" className="font-semibold text-destructive">
            {saved.length > 0 && answers.length === 0
              ? questions.problems.noCorrectAnswer
              : text.refused}
          </span>
        )}
      </div>
    </li>
  );
}

type AnswerInputProps = {
  label: string;
  content: SimpleContent;
  answers: string[];
  onChange: (answers: string[]) => void;
  onChoose: (letter: string) => void;
};

function AnswerInput({ label, content, answers, onChange, onChoose }: AnswerInputProps) {
  const { imports, questions } = getMessages();
  const text = imports.sheet;
  const choiceClass = (isChosen: boolean) =>
    cn(
      "flex h-11 min-w-11 items-center justify-center rounded-full border-2 border-input bg-background px-3 font-bold",
      isChosen && "border-primary bg-primary text-primary-foreground",
    );

  if ("options" in content) {
    return (
      <div className="flex flex-wrap gap-2">
        {content.options.map((option, index) => {
          const letter = letterOf(index);
          const isChosen = answers.includes(letter);
          return (
            <button
              key={option.id}
              type="button"
              data-answer
              aria-label={text.letter(label, letter)}
              aria-pressed={isChosen}
              className={choiceClass(isChosen)}
              onClick={() => onChoose(letter)}
            >
              {letter}
            </button>
          );
        })}
      </div>
    );
  }
  if (content.type === "true_false") {
    return (
      <div className="flex flex-wrap gap-2">
        {(["true", "false"] as const).map((value) => {
          const isChosen = answers[0] === value;
          return (
            <button
              key={value}
              type="button"
              data-answer
              aria-label={text.truth(label, questions[value])}
              aria-pressed={isChosen}
              className={choiceClass(isChosen)}
              onClick={() => onChange(isChosen ? [] : [value])}
            >
              {questions[value]}
            </button>
          );
        })}
      </div>
    );
  }
  if (content.type === "fill_blank") {
    const gaps = blankIds(content.prompt);
    return (
      <div className="flex flex-col gap-2">
        {gaps.map((id, index) => (
          <Input
            key={id}
            data-answer
            aria-label={text.blank(label, index + 1)}
            placeholder={text.blank(label, index + 1)}
            title={text.blankHint}
            autoComplete="off"
            value={answers[index] ?? ""}
            onChange={(event) =>
              onChange(
                gaps.map((_, gap) => (gap === index ? event.target.value : (answers[gap] ?? ""))),
              )
            }
          />
        ))}
      </div>
    );
  }
  const change = (value: string) => onChange(value ? [value] : []);
  if (content.type === "essay") {
    return (
      <Textarea
        data-answer
        rows={2}
        aria-label={text.answer(label)}
        placeholder={text.essayPlaceholder}
        value={answers[0] ?? ""}
        onChange={(event) => change(event.target.value)}
      />
    );
  }
  return (
    <div className="flex items-center gap-2">
      <Input
        data-answer
        aria-label={text.answer(label)}
        placeholder={text.answerPlaceholder}
        autoComplete="off"
        value={answers[0] ?? ""}
        onChange={(event) => change(event.target.value)}
      />
      {content.type === "numeric" && content.unit && <span>{content.unit}</span>}
    </div>
  );
}
