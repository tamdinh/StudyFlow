import type { Metadata } from "next";
import { AiProviderCard, AiStatus } from "@/features/admin/ai-settings";
import { SolverSettings } from "@/features/admin/solver-settings";
import { aiProblem } from "@/lib/ai-failures";
import { aiProviderIds, type AiProviderId } from "@/lib/ai-providers";
import { requireAdmin } from "@/lib/auth/current-user";
import { formatDateTime } from "@/lib/dates";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { getAiSettings, listAiErrors } from "@/services/admin/ai";

const { admin } = getMessages();
const text = admin.ai;

export const metadata: Metadata = { title: text.title };

export default async function AdminAiPage() {
  await requireAdmin();
  const [{ choice, solver, providers }, errors] = await Promise.all([
    getAiSettings(getDatabase()),
    listAiErrors(getDatabase()),
  ]);
  const inUse = providers.find(({ provider }) => provider === choice);
  return (
    <>
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-extrabold">{text.title}</h1>
        <p>{text.intro}</p>
        <p className="text-muted-foreground">{text.privacy}</p>
      </div>
      <AiStatus choice={choice} model={inUse?.model} />
      <div className="flex flex-col gap-3">
        {aiProviderIds.map((id) => (
          <AiProviderCard
            key={id}
            provider={id}
            saved={providers.find(({ provider }) => provider === id)}
            inUse={id === choice}
          />
        ))}
      </div>
      <SolverSettings
        // Read anew after a change, so that the form shows what is stored.
        key={solver ? `${solver.provider} ${solver.model}` : ""}
        solver={solver}
        providers={providers}
      />
      <section aria-labelledby="errors" className="flex flex-col gap-3">
        <h2 id="errors" className="text-lg font-bold">
          {text.errors}
        </h2>
        {errors.length === 0 ? (
          <p className="text-muted-foreground">{text.noErrors}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line rounded-md border bg-card">
            {errors.map((error) => (
              <li key={error.id} className="flex flex-col gap-1 px-4 py-3 wrap-anywhere">
                <p className="flex flex-wrap items-baseline gap-x-3">
                  <span className="font-semibold">{formatDateTime(error.createdAt)}</span>
                  <span>
                    {text.providers[error.provider as AiProviderId]}, {error.model}
                  </span>
                </p>
                <p className="text-destructive">
                  {
                    text.problems[
                      aiProblem({
                        status: error.httpStatus,
                        detail: error.detail,
                        code: error.code,
                      })
                    ]
                  }
                </p>
                <p>{error.usedRules ? text.usedRules : text.notRead}</p>
                {error.detail && (
                  <p className="text-[0.95rem] text-muted-foreground">
                    {text.answer(error.httpStatus, error.detail)}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
