"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore, useTransition, type FormEvent } from "react";
import { FormField } from "@/components/form-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { usePendingAction } from "@/components/use-pending-action";
import {
  backupDestinations,
  backupFrequencies,
  GOOGLE_CALLBACK_PATH,
  type BackupDestinationKind,
  type BackupFrequency,
  type BackupSettingsInput,
} from "@/lib/backup";
import type { ActionResult } from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";
import type { SavedBackupSettings } from "@/services/admin/backup";
import {
  backUpNowAction,
  connectGoogleAction,
  disconnectGoogleAction,
  saveBackupSettingsAction,
  testBackupDestinationAction,
  testGoogleDriveAction,
} from "./backup-actions";

type Outcome = { error: string } | { message: string };

const useOutcome = () => {
  const { form } = getMessages();
  const [outcome, setOutcome] = useState<Outcome>();
  const { pending, isRunning, start } = usePendingAction();
  const run = (
    name: string,
    action: () => Promise<ActionResult>,
    message: string,
    after?: () => void,
  ) =>
    start(name, async () => {
      setOutcome(undefined);
      const result = await action().catch(() => ({ ok: false, error: form.failed }) as const);
      setOutcome(result.ok ? { message } : { error: result.error });
      if (result.ok) after?.();
    });
  return { outcome, setOutcome, pending, isRunning, run };
};

const Result = ({ outcome }: { outcome?: Outcome }) =>
  !outcome ? null : "error" in outcome ? (
    <Alert variant="error">{outcome.error}</Alert>
  ) : (
    <Alert>{outcome.message}</Alert>
  );

/** The site's address as the browser has it. Empty while the server renders. */
const useOrigin = () =>
  useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => "",
  );

/** Which Google account takes the backups, and the way to give or take back that access. */
export function GoogleAccount({ email }: { email: string | null }) {
  const { admin, form } = getMessages();
  const text = admin.backup;
  const { outcome, setOutcome, pending, isRunning, run } = useOutcome();
  const [leaving, startLeaving] = useTransition();

  const connect = () =>
    startLeaving(async () => {
      const result = await connectGoogleAction(window.location.origin).catch(
        () => ({ ok: false, error: form.failed }) as const,
      );
      if (result.ok) window.location.assign(result.url);
      else setOutcome({ error: result.error });
    });

  return (
    <section aria-label={text.googleAccount} className="flex max-w-xl flex-col gap-3">
      <p className="font-semibold wrap-anywhere">
        {email ? text.connected(email) : text.notConnected}
      </p>
      <div className="flex flex-wrap gap-3">
        <Button variant={email ? "outline" : "default"} pending={leaving} onClick={connect}>
          {email ? text.reconnect : text.connect}
        </Button>
        {email && (
          <>
            <Button
              variant="outline"
              disabled={pending}
              pending={isRunning("testDrive")}
              onClick={() => run("testDrive", testGoogleDriveAction, text.googleOk)}
            >
              {text.test}
            </Button>
            <Button
              variant="ghost"
              disabled={pending}
              pending={isRunning("disconnect")}
              onClick={() => run("disconnect", disconnectGoogleAction, text.disconnected)}
            >
              {text.disconnect}
            </Button>
          </>
        )}
      </div>
      <Result outcome={outcome} />
    </section>
  );
}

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
      <Button
        pending={pending || isActive}
        onClick={() => run("backUp", backUpNowAction, text.requested)}
      >
        {text.now}
      </Button>
      <Result outcome={outcome} />
    </div>
  );
}

export function BackupForm({ saved }: { saved: SavedBackupSettings | null }) {
  const text = getMessages().admin.backup;
  const origin = useOrigin();
  const [values, setValues] = useState({
    destination: saved?.destination ?? ("s3" as BackupDestinationKind),
    clientId: saved?.clientId ?? "",
    clientSecret: "",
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
  const { outcome, setOutcome, pending, isRunning, run } = useOutcome();

  const field = (key: keyof typeof values) => ({
    value: values[key],
    onChange: (event: { target: { value: string } }) => {
      setValues((current) => ({ ...current, [key]: event.target.value }));
      setOutcome(undefined);
    },
    spellCheck: false,
    autoCapitalize: "none",
  });

  const isDrive = values.destination === "google_drive";
  const save = (event: FormEvent) => {
    event.preventDefault();
    const input = { ...values, hour: Number(values.hour), keep: Number(values.keep) };
    run(
      "save",
      // The server checks which destination it is, and takes that one's fields.
      () => saveBackupSettingsAction(input as BackupSettingsInput),
      text.saved,
      // Stored now, and they have no business staying in the page.
      () => setValues((current) => ({ ...current, secretKey: "", clientSecret: "", password: "" })),
    );
  };

  return (
    <form noValidate aria-label={text.settings} onSubmit={save} className="flex flex-col gap-6">
      <fieldset className="flex max-w-xl flex-col gap-4">
        <legend className="mb-3 text-lg font-bold">{text.destination}</legend>
        <FormField label={text.kind}>
          {(control) => (
            <NativeSelect {...control} {...field("destination")}>
              {backupDestinations.map((destination) => (
                <option key={destination} value={destination}>
                  {text.kinds[destination]}
                </option>
              ))}
            </NativeSelect>
          )}
        </FormField>
        <FormField label={text.folder} hint={isDrive ? text.driveFolderHint : text.folderHint}>
          {(control) => <Input {...control} {...field("folder")} />}
        </FormField>
        {isDrive ? (
          <>
            <div className="flex flex-col gap-2 text-muted-foreground">
              <p>{text.driveSteps}</p>
              <p className="font-semibold break-all text-foreground">
                {origin && `${origin}${GOOGLE_CALLBACK_PATH}`}
              </p>
            </div>
            <FormField label={text.clientId}>
              {(control) => <Input {...control} autoComplete="off" {...field("clientId")} />}
            </FormField>
            <FormField label={text.clientSecret} hint={saved?.clientId ? text.keyKept : undefined}>
              {(control) => (
                <Input
                  {...control}
                  type="password"
                  autoComplete="new-password"
                  {...field("clientSecret")}
                />
              )}
            </FormField>
          </>
        ) : (
          <>
            <FormField label={text.endpoint} hint={text.endpointHint}>
              {(control) => <Input {...control} type="url" {...field("endpoint")} />}
            </FormField>
            <FormField label={text.bucket}>
              {(control) => <Input {...control} {...field("bucket")} />}
            </FormField>
            <FormField label={text.region} hint={text.regionHint}>
              {(control) => <Input {...control} {...field("region")} />}
            </FormField>
            <FormField label={text.accessKeyId}>
              {(control) => <Input {...control} autoComplete="off" {...field("accessKeyId")} />}
            </FormField>
            <FormField label={text.secretKey} hint={saved?.accessKeyId ? text.keyKept : undefined}>
              {(control) => (
                <Input
                  {...control}
                  type="password"
                  autoComplete="new-password"
                  {...field("secretKey")}
                />
              )}
            </FormField>
          </>
        )}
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
          <Button type="submit" disabled={pending} pending={isRunning("save")}>
            {text.save}
          </Button>
          {/* Google Drive is tried with the connected account, not with what is in the form. */}
          {!isDrive && (
            <Button
              variant="outline"
              disabled={pending}
              pending={isRunning("test")}
              onClick={() => run("test", () => testBackupDestinationAction(values), text.testOk)}
            >
              {text.test}
            </Button>
          )}
        </div>
      </div>
    </form>
  );
}
