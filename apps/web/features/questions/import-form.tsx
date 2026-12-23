"use client";

import { simpleQuestionTypes } from "@studyflow/question-schema";
import { useRouter } from "next/navigation";
import { useDeferredValue, useMemo, useState, useTransition } from "react";
import { QuestionView } from "@/components/question/question-view";
import { FormField } from "@/components/form-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { getMessages } from "@/lib/i18n";
import type { CurriculumTree } from "@/services/curriculum";
import { importQuestionsAction } from "./actions";
import { Classification, type Placement } from "./classification";
import { readTable, templateCsv, type RowError } from "./import-table";

type ImportFormProps = { curriculum: CurriculumTree; initialPlacement: Placement };

function downloadTemplate() {
  const url = URL.createObjectURL(new Blob([templateCsv()], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "studyflow-cau-hoi.csv";
  link.click();
  URL.revokeObjectURL(url);
}

/** Shows what a pasted table contains before anything is saved. */
export function ImportForm({ curriculum, initialPlacement }: ImportFormProps) {
  const { form, importQuestions: text, questions } = getMessages();
  const router = useRouter();
  const [table, setTable] = useState("");
  const [placement, setPlacement] = useState(initialPlacement);
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const latest = useDeferredValue(table);
  const result = useMemo(() => (latest.trim() ? readTable(latest) : null), [latest]);
  const ready = result && result.errors.length === 0 ? result.questions : [];

  const submit = () =>
    startTransition(async () => {
      setError(undefined);
      const drafts = ready.map(({ body, ...details }) => ({
        body,
        details: { ...placement, ...details, source: "", estimatedSeconds: null },
      }));
      const saved = await importQuestionsAction(drafts).catch(
        () => ({ ok: false, error: form.failed }) as const,
      );
      if (saved.ok) router.push("/questions?status=draft");
      else setError(saved.error);
    });

  const describe = ({ row, error: code, problem }: RowError) => {
    const reason = problem ? questions.problems[problem] : text.errors[code ?? "invalid"];
    return row ? `${text.row(row)}: ${reason}` : reason;
  };

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <ol className="flex list-decimal flex-col gap-1 pl-5">
        {text.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <Button variant="outline" className="self-start" onClick={downloadTemplate}>
        {text.template}
      </Button>
      <details className="rounded-lg border bg-card p-4">
        <summary className="cursor-pointer font-medium">{text.rules}</summary>
        <ul className="mt-3 flex list-disc flex-col gap-1 pl-5 text-sm">
          {simpleQuestionTypes.map((type) => (
            <li key={type}>
              <strong>{questions.types[type]}</strong>: {text.ruleFor[type]}
            </li>
          ))}
          <li>{text.formulaRule}</li>
          <li>{text.notReading}</li>
        </ul>
      </details>
      <FormField label={text.paste}>
        {(control) => (
          <Textarea
            {...control}
            rows={8}
            wrap="off"
            className="font-mono text-sm"
            value={table}
            onChange={(event) => setTable(event.target.value)}
          />
        )}
      </FormField>
      <FormField label={text.file}>
        {(control) => (
          <Input
            {...control}
            type="file"
            accept=".csv,.tsv,.txt,text/csv"
            className="py-2"
            onChange={async (event) => setTable((await event.target.files?.[0]?.text()) ?? "")}
          />
        )}
      </FormField>
      {result && result.errors.length > 0 && (
        <div
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          <p className="font-medium">{text.errorsTitle}</p>
          <ul className="mt-1 list-disc pl-5">
            {result.errors.map((rowError, index) => (
              <li key={index}>{describe(rowError)}</li>
            ))}
          </ul>
        </div>
      )}
      {ready.length > 0 && (
        <>
          <Alert>{text.ready(ready.length)}</Alert>
          <ol className="flex max-h-[32rem] flex-col gap-4 overflow-y-auto rounded-lg border bg-card p-4">
            {ready.map(({ body }, index) => (
              <li key={index} className="flex flex-col gap-2 border-b pb-4 last:border-b-0">
                <p className="text-sm text-muted-foreground">
                  {index + 1}. {questions.types[body.content.type]}
                </p>
                <QuestionView {...body} />
              </li>
            ))}
          </ol>
          <fieldset className="grid gap-4 rounded-lg border bg-card p-5 sm:grid-cols-2">
            <legend className="px-1 font-semibold">{text.placement}</legend>
            <Classification
              details={placement}
              curriculum={curriculum}
              onChange={(change) => setPlacement((current) => ({ ...current, ...change }))}
            />
          </fieldset>
          {error && <Alert variant="error">{error}</Alert>}
          <Button className="self-start" disabled={pending} aria-busy={pending} onClick={submit}>
            {text.submit(ready.length)}
          </Button>
        </>
      )}
    </div>
  );
}
