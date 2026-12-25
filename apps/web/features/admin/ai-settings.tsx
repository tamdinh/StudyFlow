"use client";

import { useState, useTransition, type FormEvent } from "react";
import { ConfirmAction } from "@/components/confirm-action";
import { FormField } from "@/components/form-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { suggestedModels, type AiChoice, type AiProviderId } from "@/lib/ai-providers";
import type { ActionResult } from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";
import type { SavedAiProvider } from "@/services/admin/ai";
import {
  removeAiProviderAction,
  saveAiProviderAction,
  testAiProviderAction,
  turnAiOffAction,
} from "./ai-actions";

/** Which model reads documents now, with the way to stop using one. */
export function AiStatus({ choice, model }: { choice: AiChoice; model?: string }) {
  const { admin, form } = getMessages();
  const text = admin.ai;
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const turnOff = () =>
    startTransition(async () => {
      const result = await turnAiOffAction().catch(
        () => ({ ok: false, error: form.failed }) as const,
      );
      setError(result.ok ? undefined : result.error);
    });
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border bg-card px-4 py-3">
        <p role="status" className="font-semibold wrap-anywhere">
          {choice === null
            ? text.unset
            : choice === "none"
              ? text.off
              : text.using(text.providers[choice], model ?? "")}
        </p>
        {choice !== "none" && (
          <Button variant="outline" size="sm" pending={pending} onClick={turnOff}>
            {text.turnOff}
          </Button>
        )}
      </div>
      {error && <Alert variant="error">{error}</Alert>}
    </div>
  );
}

type Outcome = { error: string } | { message: string };

export function AiProviderCard({
  provider,
  saved,
  inUse,
}: {
  provider: AiProviderId;
  saved?: SavedAiProvider;
  inUse: boolean;
}) {
  const { admin, form } = getMessages();
  const text = admin.ai;
  const name = text.providers[provider];
  const isCompatible = provider === "compatible";
  const blank = {
    apiKey: "",
    model: suggestedModels[provider] ?? "",
    baseUrl: "",
    allowTraining: true,
  };
  const [values, setValues] = useState(() =>
    saved
      ? {
          apiKey: "",
          model: saved.model,
          baseUrl: saved.baseUrl ?? "",
          allowTraining: saved.allowTraining,
        }
      : blank,
  );
  const [outcome, setOutcome] = useState<Outcome>();
  const [testing, setTesting] = useState(false);
  const [pending, startTransition] = useTransition();

  const run = (action: () => Promise<ActionResult>, message: string, after?: () => void) =>
    startTransition(async () => {
      setOutcome(undefined);
      const result = await action().catch(() => ({ ok: false, error: form.failed }) as const);
      setOutcome(result.ok ? { message } : { error: result.error });
      if (result.ok) after?.();
      setTesting(false);
    });

  const save = (event: FormEvent) => {
    event.preventDefault();
    run(
      () => saveAiProviderAction({ provider, ...values }),
      text.saved,
      // The key is stored now, and has no business staying in the page.
      () => setValues((current) => ({ ...current, apiKey: "" })),
    );
  };

  const field = (key: "apiKey" | "model" | "baseUrl") => ({
    value: values[key],
    onChange: (event: { target: { value: string } }) => {
      setValues((current) => ({ ...current, [key]: event.target.value }));
      setOutcome(undefined);
    },
    spellCheck: false,
    autoCapitalize: "none",
  });

  return (
    <details className="rounded-md border bg-card" open={inUse}>
      <summary className="flex min-h-14 cursor-pointer flex-wrap items-center gap-x-3 px-4 py-2">
        <h2 className="text-lg font-bold">{name}</h2>
        {inUse && (
          <span className="rounded-sm bg-accent px-2 py-0.5 text-[0.95rem] font-semibold text-accent-foreground">
            {text.inUse}
          </span>
        )}
        <span className="text-[0.95rem] text-muted-foreground">
          {saved?.hasKey ? text.keySaved(saved.keyHint) : saved ? text.saved : text.notSet}
        </span>
      </summary>
      <form noValidate aria-label={name} onSubmit={save} className="border-t border-line px-4 py-4">
        <div className="flex max-w-xl flex-col gap-4">
          {isCompatible && (
            <FormField label={text.baseUrl} hint={text.baseUrlHint}>
              {(control) => <Input {...control} type="url" {...field("baseUrl")} />}
            </FormField>
          )}
          <FormField
            label={text.apiKey}
            hint={saved?.hasKey ? text.keepKey : isCompatible ? text.optionalKey : undefined}
          >
            {(control) => (
              // Not to be remembered by the browser as the password of this site.
              <Input
                {...control}
                type="password"
                autoComplete="new-password"
                {...field("apiKey")}
              />
            )}
          </FormField>
          <FormField label={text.model} hint={text.modelHint}>
            {(control) => <Input {...control} {...field("model")} />}
          </FormField>
          {provider === "openrouter" && (
            <div className="flex flex-col gap-1">
              <label className="flex min-h-11 cursor-pointer items-center gap-3 font-semibold">
                <input
                  type="checkbox"
                  className="size-5.5 shrink-0 accent-primary"
                  checked={values.allowTraining}
                  aria-describedby="training-hint"
                  onChange={(event) => {
                    const allowTraining = event.target.checked;
                    setValues((current) => ({ ...current, allowTraining }));
                    setOutcome(undefined);
                  }}
                />
                {text.allowTraining}
              </label>
              <p id="training-hint" className="text-sm text-muted-foreground">
                {text.allowTrainingHint}
              </p>
            </div>
          )}
          {outcome &&
            ("error" in outcome ? (
              <Alert variant="error">{outcome.error}</Alert>
            ) : (
              <Alert>{outcome.message}</Alert>
            ))}
          <div className="flex flex-wrap gap-3">
            <Button type="submit" size="sm" disabled={pending} pending={pending && !testing}>
              {text.save}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={pending}
              pending={testing}
              onClick={() => {
                setTesting(true);
                run(() => testAiProviderAction({ provider, ...values }), text.testOk);
              }}
            >
              {testing ? text.testing : text.test}
            </Button>
            {saved && (
              <ConfirmAction
                label={text.remove}
                title={text.removeTitle(name)}
                hint={text.removeHint}
                size="sm"
                trigger={{ variant: "ghost" }}
                action={async () => {
                  const result = await removeAiProviderAction(provider);
                  if (result.ok) {
                    setValues(blank);
                    setOutcome(undefined);
                  }
                  return result;
                }}
              />
            )}
          </div>
        </div>
      </form>
    </details>
  );
}
