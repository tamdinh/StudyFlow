"use client";

import { useState, type FormEvent } from "react";
import { FormField } from "@/components/form-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { usePendingAction } from "@/components/use-pending-action";
import { aiProviderIds, suggestedModels, type AiProviderId } from "@/lib/ai-providers";
import type { ActionResult } from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";
import type { SavedAiProvider, SolverChoice, SubjectSolver } from "@/services/admin/ai";
import { clearSolverAction, saveSolverAction, testAiProviderAction } from "./ai-actions";

type SolverSettingsProps = {
  solver: SolverChoice;
  subjects: SubjectSolver[];
  providers: SavedAiProvider[];
};

/** Which models suggest answers: a default one, and others for single subjects. */
export function SolverSettings({ solver, subjects, providers }: SolverSettingsProps) {
  const text = getMessages().admin.ai.solver;
  // Here, so that a slot stays open while it is read anew after a change.
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const slots = [
    { subjectId: null, name: text.default, solver },
    ...subjects.map(({ id, name, solver }) => ({
      subjectId: id,
      name: text.subject(name),
      solver,
    })),
  ];
  return (
    <section aria-labelledby="solver" className="flex flex-col gap-3">
      <h2 id="solver" className="text-lg font-bold">
        {text.title}
      </h2>
      <p className="text-muted-foreground">{text.intro}</p>
      {slots.map((slot) => (
        <SolverSlot
          // Read anew after a change, so that the form shows what is stored.
          key={`${slot.subjectId} ${slot.solver?.provider} ${slot.solver?.model}`}
          {...slot}
          providers={providers}
          isOpen={open[String(slot.subjectId)] ?? false}
          onToggle={(isOpen) =>
            setOpen((current) => ({ ...current, [String(slot.subjectId)]: isOpen }))
          }
        />
      ))}
    </section>
  );
}

type SolverSlotProps = {
  /** Null for the default model. */
  subjectId: string | null;
  name: string;
  solver: SolverChoice;
  providers: SavedAiProvider[];
  isOpen: boolean;
  onToggle: (isOpen: boolean) => void;
};

function SolverSlot({ subjectId, name, solver, providers, isOpen, onToggle }: SolverSlotProps) {
  const { admin, form } = getMessages();
  const text = admin.ai;
  const [provider, setProvider] = useState<AiProviderId | "">(solver?.provider ?? "");
  const [values, setValues] = useState({ apiKey: "", model: solver?.model ?? "", baseUrl: "" });
  const [outcome, setOutcome] = useState<{ error: string } | { message: string }>();
  const { pending, isRunning, start } = usePendingAction();
  const fallback = subjectId ? text.solver.useDefault : text.solver.same;
  const saved = providers.find((each) => each.provider === provider);

  const run = (name: string, action: () => Promise<ActionResult>, message: string) =>
    start(name, async () => {
      setOutcome(undefined);
      const result = await action().catch(() => ({ ok: false, error: form.failed }) as const);
      setOutcome(result.ok ? { message } : { error: result.error });
      // A stored key has no business staying in the page.
      if (result.ok) setValues((current) => ({ ...current, apiKey: "" }));
    });

  const input = (id: AiProviderId) => ({
    provider: id,
    ...values,
    baseUrl: saved?.baseUrl ?? values.baseUrl,
    allowTraining: saved?.allowTraining,
  });
  const save = (event: FormEvent) => {
    event.preventDefault();
    run(
      "save",
      () =>
        provider ? saveSolverAction(input(provider), subjectId) : clearSolverAction(subjectId),
      text.saved,
    );
  };
  const field = (key: "apiKey" | "model" | "baseUrl") => ({
    value: values[key],
    onChange: (event: { target: { value: string } }) => {
      setValues((current) => ({ ...current, [key]: event.target.value }));
      setOutcome(undefined);
    },
  });

  return (
    <details
      className="rounded-md border bg-card"
      open={isOpen}
      onToggle={(event) => onToggle(event.currentTarget.open)}
    >
      <summary className="flex min-h-14 cursor-pointer flex-wrap items-center gap-x-3 px-4 py-2">
        <h3 className="font-bold">{name}</h3>
        <span className="text-[0.95rem] wrap-anywhere text-muted-foreground">
          {solver ? text.using(text.providers[solver.provider], solver.model) : fallback}
        </span>
      </summary>
      <form aria-label={name} onSubmit={save} className="border-t border-line p-4">
        <div className="flex max-w-xl flex-col gap-3">
          <FormField label={text.solver.provider}>
            {(control) => (
              <NativeSelect
                {...control}
                value={provider}
                onChange={(event) => {
                  const next = event.target.value as AiProviderId | "";
                  setProvider(next);
                  const model = next === solver?.provider ? solver.model : "";
                  setValues({
                    apiKey: "",
                    model: model || (next && suggestedModels[next]) || "",
                    baseUrl: "",
                  });
                  setOutcome(undefined);
                }}
              >
                <option value="">{fallback}</option>
                {aiProviderIds.map((id) => (
                  <option key={id} value={id}>
                    {text.providers[id]}
                  </option>
                ))}
              </NativeSelect>
            )}
          </FormField>
          {provider && (
            <>
              {provider === "compatible" && !saved?.baseUrl && (
                <FormField label={text.baseUrl} hint={text.baseUrlHint}>
                  {(control) => <Input {...control} inputMode="url" {...field("baseUrl")} />}
                </FormField>
              )}
              <FormField
                label={text.apiKey}
                hint={
                  saved?.hasKey
                    ? `${text.keySaved(saved.keyHint)}. ${text.keepKey}`
                    : provider === "compatible"
                      ? text.optionalKey
                      : undefined
                }
              >
                {(control) => (
                  <Input
                    {...control}
                    type="password"
                    autoComplete="new-password"
                    {...field("apiKey")}
                  />
                )}
              </FormField>
              <FormField label={text.model} hint={text.solver.modelHint}>
                {(control) => <Input {...control} {...field("model")} />}
              </FormField>
            </>
          )}
          {outcome &&
            ("error" in outcome ? (
              <Alert variant="error">{outcome.error}</Alert>
            ) : (
              <Alert>{outcome.message}</Alert>
            ))}
          <div className="flex flex-wrap gap-3">
            <Button
              type="submit"
              size="sm"
              disabled={pending || (!provider && !solver)}
              pending={isRunning("save")}
            >
              {text.solver.save}
            </Button>
            {provider && (
              <Button
                variant="outline"
                size="sm"
                disabled={pending}
                pending={isRunning("test")}
                onClick={() =>
                  run("test", () => testAiProviderAction(input(provider)), text.testOk)
                }
              >
                {text.test}
              </Button>
            )}
          </div>
        </div>
      </form>
    </details>
  );
}
