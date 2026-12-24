"use client";

import { useState, useTransition, type FormEvent } from "react";
import { FormField } from "@/components/form-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { aiProviderIds, suggestedModels, type AiProviderId } from "@/lib/ai-providers";
import type { ActionResult } from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";
import type { SavedAiProvider, SolverChoice } from "@/services/admin/ai";
import { clearSolverAction, saveSolverAction, testAiProviderAction } from "./ai-actions";

type SolverSettingsProps = { solver: SolverChoice; providers: SavedAiProvider[] };

/** Which model suggests answers: the reading one, or another of any provider. */
export function SolverSettings({ solver, providers }: SolverSettingsProps) {
  const { admin, form } = getMessages();
  const text = admin.ai;
  const [provider, setProvider] = useState<AiProviderId | "">(solver?.provider ?? "");
  const [values, setValues] = useState({ apiKey: "", model: solver?.model ?? "", baseUrl: "" });
  const [outcome, setOutcome] = useState<{ error: string } | { message: string }>();
  const [pending, startTransition] = useTransition();
  const saved = providers.find((each) => each.provider === provider);

  const run = (action: () => Promise<ActionResult>, message: string) =>
    startTransition(async () => {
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
    run(() => (provider ? saveSolverAction(input(provider)) : clearSolverAction()), text.saved);
  };
  const field = (key: "apiKey" | "model" | "baseUrl") => ({
    value: values[key],
    onChange: (event: { target: { value: string } }) => {
      setValues((current) => ({ ...current, [key]: event.target.value }));
      setOutcome(undefined);
    },
  });

  return (
    <section aria-labelledby="solver" className="flex flex-col gap-3">
      <h2 id="solver" className="text-lg font-bold">
        {text.solver.title}
      </h2>
      <p className="text-muted-foreground">{text.solver.intro}</p>
      <p className="font-semibold wrap-anywhere">
        {solver ? text.using(text.providers[solver.provider], solver.model) : text.solver.sameInUse}
      </p>
      <form onSubmit={save} className="flex flex-col gap-3 rounded-md border bg-card p-4">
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
              <option value="">{text.solver.same}</option>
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
          <Button type="submit" size="sm" disabled={pending || (!provider && !solver)}>
            {text.solver.save}
          </Button>
          {provider && (
            <Button
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() => run(() => testAiProviderAction(input(provider)), text.testOk)}
            >
              {text.test}
            </Button>
          )}
        </div>
      </form>
    </section>
  );
}
