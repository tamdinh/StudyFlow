"use client";

import { Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ConfirmAction } from "@/components/confirm-action";
import { SubjectTile } from "@/components/subject-tile";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { giveExamAction } from "@/features/assignments/actions";
import { deleteImportAction } from "@/features/imports/actions";
import { getMessages } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { archiveExamAction, deleteExamAction } from "./actions";

export type LibraryState =
  | { kind: "check"; count: number; href: string }
  | { kind: "done"; score: string; href: string }
  | { kind: "waiting"; count: number; href: string }
  | { kind: "ready" | "given" | "draft" | "reading" | "unreadable" };

export type LibraryRow = {
  id: string;
  /** A document that has not become an exam has only itself to show. */
  kind: "exam" | "document";
  title: string;
  details: string;
  subject: string | null;
  questionCount: number | null;
  state: LibraryState;
  isAssigned: boolean;
  isArchived: boolean;
};

/** The exams and the documents on their way to become one, to filter and search. */
export function ExamLibrary({
  rows,
  students,
}: {
  rows: LibraryRow[];
  students: { id: string; displayName: string }[];
}) {
  const { exams } = getMessages();
  const text = exams.library;
  const [subject, setSubject] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const subjects = [...new Set(rows.flatMap((row) => row.subject ?? []))].sort((a, b) =>
    a.localeCompare(b, "vi"),
  );
  const fold = (value: string) => value.normalize("NFC").toLocaleLowerCase("vi");
  const shown = rows.filter(
    (row) =>
      (subject === null || row.subject === subject) &&
      fold(`${row.title} ${row.details}`).includes(fold(query.trim())),
  );
  const cell = "px-4 py-3 align-middle max-md:block max-md:px-0 max-md:py-1";

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label={text.filter} className="flex flex-wrap gap-2">
          {[null, ...subjects].map((name) => (
            <Button
              key={name ?? ""}
              size="sm"
              variant="outline"
              aria-pressed={subject === name}
              className="aria-pressed:bg-primary aria-pressed:text-primary-foreground"
              onClick={() => setSubject(name)}
            >
              {name ?? text.all}
            </Button>
          ))}
        </div>
        <Input
          type="search"
          aria-label={text.search}
          placeholder={text.searchHint}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="w-full sm:w-72"
        />
      </div>
      {shown.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border bg-card px-6 py-12 text-center">
          <p className="font-semibold">{text.noMatch}</p>
          <Button
            variant="outline"
            onClick={() => {
              setSubject(null);
              setQuery("");
            }}
          >
            {text.showAll}
          </Button>
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border bg-card">
          <table className="w-full text-left max-md:block">
            <thead className="max-md:sr-only">
              <tr className="text-sm text-muted-foreground">
                <th className="w-[36%] px-4 py-3 font-semibold">{text.columns.exam}</th>
                <th className="px-4 py-3 font-semibold">{text.columns.subject}</th>
                <th className="px-4 py-3 font-semibold">{text.columns.count}</th>
                <th className="px-4 py-3 font-semibold">{text.columns.state}</th>
                <th className="px-4 py-3 font-semibold">{text.columns.actions}</th>
              </tr>
            </thead>
            <tbody className="max-md:block">
              {shown.map((row) => (
                <tr
                  key={row.id}
                  aria-label={row.title}
                  className="border-t border-line max-md:block max-md:px-4 max-md:py-3 max-md:first:border-t-0"
                >
                  <th scope="row" className={cn(cell, "font-semibold")}>
                    <div className="flex items-center gap-3.5">
                      <SubjectTile subject={row.subject} />
                      <div className="min-w-0">
                        <Link
                          href={row.kind === "exam" ? `/exams/${row.id}` : `/imports/${row.id}`}
                          className="wrap-anywhere hover:text-primary hover:underline"
                        >
                          {row.title}
                        </Link>
                        {row.details && (
                          <p className="text-sm font-normal text-muted-foreground wrap-anywhere">
                            {row.details}
                          </p>
                        )}
                      </div>
                    </div>
                  </th>
                  <td className={cn(cell, "max-md:hidden")}>{row.subject ?? "–"}</td>
                  <td className={cn(cell, "tabular-nums max-md:hidden")}>
                    {row.questionCount ?? "–"}
                  </td>
                  <td className={cell}>
                    <State state={row.state} />
                  </td>
                  <td className={cell}>
                    <Actions row={row} students={students} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function State({ state }: { state: LibraryState }) {
  const { assignments, exams } = getMessages();
  const text = exams.library;
  const flag = "inline-block rounded-sm px-2.5 py-1 text-sm font-semibold";
  switch (state.kind) {
    case "check":
      return (
        <span className={cn(flag, "bg-warning text-warning-foreground")}>
          {text.check(state.count)}
        </span>
      );
    case "waiting":
      return (
        <span className={cn(flag, "bg-warning text-warning-foreground")}>
          {assignments.waiting(state.count)}
        </span>
      );
    case "done":
      return (
        <span className="flex items-baseline gap-2">
          <span className="font-hand text-3xl leading-none text-pen">{state.score}</span>
          <span>{text.points}</span>
        </span>
      );
    case "given":
      return <span className="font-semibold text-success">{text.given}</span>;
    case "unreadable":
      return <span className="font-semibold text-destructive">{text.unreadable}</span>;
    default:
      return <span>{text[state.kind]}</span>;
  }
}

function Actions({
  row,
  students,
}: {
  row: LibraryRow;
  students: { id: string; displayName: string }[];
}) {
  const { exams } = getMessages();
  const text = exams.library;
  const { state } = row;
  const outline = buttonVariants({ variant: "outline", size: "sm" });
  const [first, ...others] = students;
  const trash = <Trash2 aria-hidden className="size-5" />;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {state.kind === "check" && (
        <Link href={state.href} className={outline}>
          {text.review}
        </Link>
      )}
      {(state.kind === "done" || state.kind === "waiting") && (
        <Link href={state.href} className={outline}>
          {text.attempt}
        </Link>
      )}
      {(state.kind === "reading" || state.kind === "unreadable") && (
        <Link href={`/imports/${row.id}`} className={outline}>
          {text.open}
        </Link>
      )}
      {state.kind === "ready" &&
        (first && others.length === 0 ? (
          <ConfirmAction
            size="sm"
            variant="default"
            trigger={{ variant: "outline" }}
            label={text.give}
            title={text.giveTitle(first.displayName)}
            hint={text.giveHint}
            action={giveExamAction.bind(null, row.id, first.id)}
          />
        ) : (
          // With several children, or none yet, there is something to choose first.
          <Link href={first ? `/exams/${row.id}` : "/students/new"} className={outline}>
            {text.give}
          </Link>
        ))}
      {row.kind === "exam" && !row.isArchived && (
        <Link
          href={`/exams/${row.id}/edit`}
          className="inline-flex min-h-11 items-center px-2 font-semibold text-primary hover:underline"
        >
          {text.edit}
        </Link>
      )}
      <span className="ml-auto">
        {row.kind === "document" ? (
          <ConfirmAction
            label={text.remove(row.title)}
            confirmLabel={getMessages().imports.delete}
            title={getMessages().imports.deleteTitle}
            hint={getMessages().imports.deleteHint}
            trigger={{ icon: trash }}
            action={deleteImportAction.bind(null, row.id)}
          />
        ) : !row.isAssigned ? (
          <ConfirmAction
            label={text.remove(row.title)}
            confirmLabel={exams.delete}
            title={text.removeTitle}
            hint={text.removeHint}
            trigger={{ icon: trash }}
            action={deleteExamAction.bind(null, row.id)}
          />
        ) : (
          !row.isArchived && (
            <ConfirmAction
              label={text.archive(row.title)}
              confirmLabel={exams.archive}
              title={text.archiveTitle}
              hint={text.archiveHint}
              trigger={{ icon: trash }}
              action={archiveExamAction.bind(null, row.id, true)}
            />
          )
        )}
      </span>
    </div>
  );
}
