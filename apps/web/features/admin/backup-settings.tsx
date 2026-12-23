"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition, type FormEvent } from "react";
import { FormField } from "@/components/form-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { backupFrequencies, type BackupFrequency } from "@/lib/backup";
import type { ActionResult } from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";
import type { SavedBackupSettings } from "@/services/admin/backup";
import {
  backUpNowAction,
  saveBackupSettingsAction,
  testBackupDestinationAction,
} from "./backup-actions";

type Outcome = { error: string } | { message: string };

const useOutcome = () => {
  const { form } = getMessages();
  const [outcome, setOutcome] = useState<Outcome>();
  const [pending, startTransition] = useTransition();
  const run = (action: () => Promise<ActionResult>, message: string, after?: () => void) =>
    startTransition(async () => {
      setOutcome(undefined);
      const result = await action().catch(() => ({ ok: false, error: form.failed }) as const);
      setOutcome(result.ok ? { message } : { error: result.error });
      if (result.ok) after?.();
    });
  return { outcome, setOutcome, pending, run };
};

const Result = ({ outcome }: { outcome?: Outcome }) =>
  !outcome ? null : "error" in outcome ? (
    <Alert variant="error">{outcome.error}</Alert>
  ) : (
    <Alert>{outcome.message}</Alert>
  );

/** Asks for a backup, and reloads the page while one is waiting or running. */
export function BackupNow({ isActive }: { isActive: boolean }) {
  const text = getMessages().admin.backup;
  const router = useRouter();
  const { outcome, pending, run } = useOutcome();

  useEffect(() => {
    if (!isActive) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 3000);
    return () => clearInterval(timer);
  }, [isActive, router]);

  return (
    <div className="flex flex-col items-start gap-3">
      <Button disabled={pending || isActive} onClick={() => run(backUpNowAction, text.requested)}>
        {text.now}
      </Button>
      <Result outcome={outcome} />
    </div>
  );
}

export function BackupForm({ saved }: { saved: SavedBackupSettings | null }) {
  const text = getMessages().admin.backup;
  const [values, setValues] = useState({
    endpoint: saved?.endpoint ?? "",
    region: saved?.region ?? "auto",
    bucket: saved?.bucket ?? "",
    folder: saved?.folder ?? "studyflow",
    accessKeyId: saved?.accessKeyId ?? "",
    secretKey: "",
    password: "",
    frequency: saved?.frequency ?? ("daily" as BackupFrequency),
    hour: String(saved?.hour ?? 2),
    keep: String(saved?.keep ?? 14),
  });
  const { outcome, setOutcome, pending, run } = useOutcome();

  const field = (key: keyof typeof values) => ({
    value: values[key],
    onChange: (event: { target: { value: string } }) => {
      setValues((current) => ({ ...current, [key]: event.target.value }));
      setOutcome(undefined);
    },
    spellCheck: false,
    autoCapitalize: "none",
  });

  const save = (event: FormEvent) => {
    event.preventDefault();
    run(
      () =>
        saveBackupSettingsAction({
          ...values,
          hour: Number(values.hour),
          keep: Number(values.keep),
        }),
      text.saved,
      // Stored now, and they have no business staying in the page.
      () => setValues((current) => ({ ...current, secretKey: "", password: "" })),
    );
  };

  return (
    <form noValidate aria-label={text.settings} onSubmit={save} className="flex flex-col gap-6">
      <fieldset className="flex max-w-xl flex-col gap-4">
        <legend className="mb-3 text-lg font-bold">{text.destination}</legend>
        <FormField label={text.endpoint} hint={text.endpointHint}>
          {(control) => <Input {...control} type="url" {...field("endpoint")} />}
        </FormField>
        <FormField label={text.bucket}>
          {(control) => <Input {...control} {...field("bucket")} />}
        </FormField>
        <FormField label={text.folder} hint={text.folderHint}>
          {(control) => <Input {...control} {...field("folder")} />}
        </FormField>
        <FormField label={text.region} hint={text.regionHint}>
          {(control) => <Input {...control} {...field("region")} />}
        </FormField>
        <FormField label={text.accessKeyId}>
          {(control) => <Input {...control} autoComplete="off" {...field("accessKeyId")} />}
        </FormField>
        <FormField label={text.secretKey} hint={saved ? text.keyKept : undefined}>
          {(control) => (
            <Input
              {...control}
              type="password"
              autoComplete="new-password"
              {...field("secretKey")}
            />
          )}
        </FormField>
      </fieldset>
      <fieldset className="flex max-w-xl flex-col gap-4">
        <legend className="mb-3 text-lg font-bold">{text.protection}</legend>
        <FormField label={text.password} hint={saved ? text.passwordKept : text.passwordHint}>
          {(control) => (
            <Input
              {...control}
              type="password"
              autoComplete="new-password"
              {...field("password")}
            />
          )}
        </FormField>
      </fieldset>
      <fieldset className="flex max-w-xl flex-col gap-4">
        <legend className="mb-3 text-lg font-bold">{text.schedule}</legend>
        <FormField label={text.frequency}>
          {(control) => (
            <NativeSelect {...control} {...field("frequency")}>
              {backupFrequencies.map((frequency) => (
                <option key={frequency} value={frequency}>
                  {text.frequencies[frequency]}
                </option>
              ))}
            </NativeSelect>
          )}
        </FormField>
        <FormField label={text.hour} hint={text.hourHint}>
          {(control) => (
            <NativeSelect {...control} {...field("hour")}>
              {Array.from({ length: 24 }, (_, hour) => (
                <option key={hour} value={hour}>
                  {`${String(hour).padStart(2, "0")}:00`}
                </option>
              ))}
            </NativeSelect>
          )}
        </FormField>
        <FormField label={text.keep} hint={text.keepHint}>
          {(control) => <Input {...control} type="number" min={1} max={90} {...field("keep")} />}
        </FormField>
      </fieldset>
      <div className="flex max-w-xl flex-col gap-3">
        <Result outcome={outcome} />
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={pending}>
            {text.save}
          </Button>
          <Button
            variant="outline"
            disabled={pending}
            onClick={() => run(() => testBackupDestinationAction(values), text.testOk)}
          >
            {text.test}
          </Button>
        </div>
      </div>
    </form>
  );
}
