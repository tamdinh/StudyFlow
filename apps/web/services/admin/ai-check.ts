import "server-only";
import type { AiProviderId } from "@/lib/ai-providers";

/*
 * Asks a provider whether it knows the key and the model, without spending anything. Whether the model
 * can also read pictures and answer in a JSON schema only shows when it reads a document.
 */

export type AiCheck = "ok" | "bad_key" | "unknown_model" | "no_answer";

type Request = { provider: AiProviderId; apiKey: string; model: string; baseUrl: string };

/** As in the worker's `providers.py`, and the addresses that its libraries use. */
const addresses = {
  openai: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta/openai",
  openrouter: "https://openrouter.ai/api/v1",
};

export async function checkAiProvider(
  { provider, apiKey, model, baseUrl }: Request,
  send: typeof fetch = fetch,
): Promise<AiCheck> {
  const base = provider === "compatible" ? baseUrl.replace(/\/+$/, "") : addresses[provider];
  const headers: Record<string, string> =
    provider === "anthropic"
      ? { "x-api-key": apiKey, "anthropic-version": "2023-06-01" }
      : { authorization: `Bearer ${apiKey}` };
  const get = (path: string) =>
    // A redirect would take the key somewhere else.
    send(`${base}${path}`, { headers, redirect: "error", signal: AbortSignal.timeout(15_000) });
  const failure = (status: number): AiCheck => {
    // Gemini says 400 to a wrong key.
    if (status === 401 || status === 403 || (status === 400 && provider === "gemini")) {
      return "bad_key";
    }
    return "no_answer";
  };
  try {
    // These two say whether they have a model. A server of one's own may only list them all.
    if (provider === "openai" || provider === "anthropic" || provider === "gemini") {
      const response = await get(`/models/${encodeURIComponent(model)}`);
      if (response.ok) return "ok";
      return response.status === 404 ? "unknown_model" : failure(response.status);
    }
    // OpenRouter lists its models to anyone, so the key needs a question of its own.
    if (provider === "openrouter") {
      const response = await get("/key");
      if (!response.ok) return failure(response.status);
    }
    const response = await get("/models");
    if (!response.ok) return failure(response.status);
    const { data } = (await response.json()) as { data?: { id?: unknown }[] };
    if (!Array.isArray(data)) return "no_answer";
    return data.some(({ id }) => id === model) ? "ok" : "unknown_model";
  } catch {
    // Unreachable, too slow, redirected, or not JSON.
    return "no_answer";
  }
}
