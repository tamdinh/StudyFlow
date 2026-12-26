import type { Metadata } from "next";
import { Alert } from "@/components/ui/alert";
import { BackupForm, BackupNow, GoogleAccount } from "@/features/admin/backup-settings";
import { requireAdmin } from "@/lib/auth/current-user";
import { formatDateTime } from "@/lib/dates";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { getBackups } from "@/services/admin/backup";

const { admin } = getMessages();
const text = admin.backup;

export const metadata: Metadata = { title: text.title };

const megabytes = (bytes: number) =>
  `${(bytes / 1_000_000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} MB`;

export default async function AdminBackupPage({ searchParams }: PageProps<"/admin/backup">) {
  await requireAdmin();
  const { google } = await searchParams;
  const { settings, runs, lastDone } = await getBackups(getDatabase());
  const latest = runs[0];
  const isActive = latest?.status === "queued" || latest?.status === "running";
  return (
    <>
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-extrabold">{text.title}</h1>
        <p>{text.intro}</p>
        <p className="text-muted-foreground">{text.restoreHint}</p>
      </div>
      <div className="flex flex-col gap-2">
        <p role="status" className="font-semibold">
          {lastDone ? text.last(formatDateTime(lastDone)) : text.never}{" "}
          {settings?.nextRunAt ? text.next(formatDateTime(settings.nextRunAt)) : text.noSchedule}
        </p>
        {latest?.status === "failed" && <Alert variant="error">{text.lastFailed}</Alert>}
        {settings && <BackupNow isActive={isActive} />}
      </div>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,36rem)_minmax(0,1fr)] lg:items-start">
        <div className="flex flex-col gap-6">
          {google === "failed" && <Alert variant="error">{text.connectFailed}</Alert>}
          {settings?.destination === "google_drive" && (
            <GoogleAccount email={settings.googleEmail} />
          )}
          <BackupForm saved={settings} />
        </div>
        {runs.length > 0 && (
          <section aria-labelledby="history" className="flex flex-col gap-3">
            <h2 id="history" className="text-lg font-bold">
              {text.history}
            </h2>
            <ul className="flex flex-col divide-y divide-line rounded-md border bg-card">
              {runs.map((run) => (
                <li
                  key={run.id}
                  className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-4 py-3"
                >
                  <span className="font-semibold">{formatDateTime(run.createdAt)}</span>
                  <span className={run.status === "failed" ? "text-destructive" : undefined}>
                    {text.statuses[run.status]}
                  </span>
                  {run.status === "done" && (
                    <span className="text-muted-foreground">
                      {text.contents(megabytes(run.sizeBytes ?? 0), run.fileCount ?? 0)}
                    </span>
                  )}
                  {run.errorCode && (
                    <span className="basis-full text-muted-foreground">
                      {text.errors[run.errorCode as keyof typeof text.errors] ??
                        text.errors.unexpected}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
