import "server-only";
import { aiProblem, type AiProblem } from "@/lib/ai-failures";
import type { AiProviderId } from "@/lib/ai-providers";

/*
 * Sends a provider a tiny request in the shape that the worker uses: a picture, an answer in a JSON
 * schema, and for OpenRouter the same choice of companies. Knowing the key and the model is not enough,
 * since the request for a document can still be turned down. It costs next to nothing.
 */

export type AiCheck =
  { ok: true } | { ok: false; problem: AiProblem; status: number | null; detail: string | null };

type Request = {
  provider: AiProviderId;
  apiKey: string;
  model: string;
  baseUrl: string;
  allowTraining?: boolean;
};

/** As in the worker's `providers.py`, and the addresses that its libraries use. */
const addresses = {
  openai: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta/openai",
  openrouter: "https://openrouter.ai/api/v1",
};
/** `MAX_OUTPUT_TOKENS` and `openrouter_routing` of `providers.py`. A model may refuse either. */
const maxOutputTokens = 64_000;
const openRouterRouting = (allowTraining: boolean) => ({
  provider: { require_parameters: true, ...(!allowTraining && { data_collection: "deny" }) },
});
const maxDetail = 1000;

/** A white square, 64 pixels wide. */
const jpeg =
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCABAAEADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD0CiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigD//2Q==";
const dataUrl = `data:image/jpeg;base64,${jpeg}`;
const instructions = "This is a test of the connection. Answer in the requested JSON shape.";
const question = "Is the picture white?";
const schema = {
  type: "object",
  properties: { ok: { type: "boolean" } },
  required: ["ok"],
  additionalProperties: false,
};

function trial({ provider, model, allowTraining = true }: Request): { path: string; body: object } {
  if (provider === "openai") {
    return {
      path: "/responses",
      body: {
        model,
        instructions,
        input: [
          {
            role: "user",
            content: [
              { type: "input_text", text: question },
              { type: "input_image", image_url: dataUrl, detail: "high" },
            ],
          },
        ],
        text: { format: { type: "json_schema", name: "exam", strict: true, schema } },
        max_output_tokens: maxOutputTokens,
        store: false,
      },
    };
  }
  if (provider === "anthropic") {
    return {
      path: "/messages",
      body: {
        model,
        system: instructions,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: question },
              { type: "image", source: { type: "base64", media_type: "image/jpeg", data: jpeg } },
            ],
          },
        ],
        output_config: { format: { type: "json_schema", schema } },
        max_tokens: maxOutputTokens,
        // As the worker does: without it, so large a limit is refused.
        stream: true,
      },
    };
  }
  return {
    path: "/chat/completions",
    body: {
      model,
      messages: [
        { role: "system", content: instructions },
        {
          role: "user",
          content: [
            { type: "text", text: question },
            { type: "image_url", image_url: { url: dataUrl, detail: "high" } },
          ],
        },
      ],
      response_format: {
        type: "json_schema",
        json_schema: { name: "exam", strict: true, schema },
      },
      ...(provider === "openrouter" ? openRouterRouting(allowTraining) : {}),
    },
  };
}

/** The provider's words for what is wrong, without the key. */
function wordsOf(text: string, apiKey: string): string | null {
  let words = text;
  try {
    const { error } = JSON.parse(text) as {
      error?: { message?: unknown; metadata?: { raw?: unknown } };
    };
    if (typeof error?.message === "string") {
      const raw = error.metadata?.raw;
      words = typeof raw === "string" ? `${error.message} ${raw}` : error.message;
    }
  } catch {
    // Not JSON: the text as it is.
  }
  if (apiKey.length >= 8) words = words.replaceAll(apiKey, "***");
  return words.trim().slice(0, maxDetail) || null;
}

export async function checkAiProvider(
  request: Request,
  send: typeof fetch = fetch,
): Promise<AiCheck> {
  const { provider, apiKey, baseUrl } = request;
  const base = provider === "compatible" ? baseUrl.replace(/\/+$/, "") : addresses[provider];
  const headers: Record<string, string> = {
    "content-type": "application/json",
    ...(provider === "anthropic"
      ? { "x-api-key": apiKey, "anthropic-version": "2023-06-01" }
      : { authorization: `Bearer ${apiKey}` }),
  };
  const failed = (status: number | null, detail: string | null): AiCheck => ({
    ok: false,
    problem: status === null ? "no_answer" : aiProblem({ status, detail }),
    status,
    detail,
  });
  const { path, body } = trial(request);
  try {
    const response = await send(`${base}${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      // A redirect would take the key somewhere else.
      redirect: "error",
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) return failed(response.status, wordsOf(await response.text(), apiKey));
    if (provider === "anthropic") {
      // Accepted. What the model says does not matter.
      await response.body?.cancel();
      return { ok: true };
    }
    const answer = (await response.json()) as {
      output?: unknown;
      choices?: unknown[];
      error?: { code?: unknown } | null;
    };
    // OpenRouter can report the failure of the company behind it in a successful response.
    if (answer.error) {
      const { code } = answer.error;
      return failed(
        typeof code === "number" ? code : null,
        wordsOf(JSON.stringify(answer), apiKey),
      );
    }
    const answered = provider === "openai" ? answer.output : answer.choices?.length;
    return answered ? { ok: true } : failed(null, null);
  } catch (error) {
    // Unreachable, too slow, redirected, or not JSON.
    return failed(null, error instanceof Error ? wordsOf(error.message, apiKey) : null);
  }
}
