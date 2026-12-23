import type { Metadata } from "next";
import { AiProviderCard, AiStatus } from "@/features/admin/ai-settings";
import { aiProviderIds } from "@/lib/ai-providers";
import { requireAdmin } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { getAiSettings } from "@/services/admin/ai";

const { admin } = getMessages();
const text = admin.ai;

export const metadata: Metadata = { title: text.title };

export default async function AdminAiPage() {
  await requireAdmin();
  const { choice, providers } = await getAiSettings(getDatabase());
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
    </>
  );
}
