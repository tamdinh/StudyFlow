import { describe, expect, it, vi } from "vitest";
import { checkAiProvider } from "./ai-check";

const answering = (response: Response) => vi.fn<typeof fetch>().mockResolvedValue(response);
const refusal = (status: number, message: string) =>
  Response.json({ error: { message } }, { status });
const sent = (send: ReturnType<typeof answering>) =>
  JSON.parse(send.mock.calls[0]?.[1]?.body as string) as Record<string, unknown>;

const entered = { apiKey: "sk-secret-123456", model: "a-model", baseUrl: "" };

describe("testing a connection", () => {
  it("sends OpenAI a picture and a schema, with the key in its header", async () => {
    const send = answering(Response.json({ output: [] }));
    expect(await checkAiProvider({ ...entered, provider: "openai" }, send)).toEqual({ ok: true });
    expect(send.mock.calls[0]).toMatchObject([
      "https://api.openai.com/v1/responses",
      { method: "POST", headers: { authorization: `Bearer ${entered.apiKey}` }, redirect: "error" },
    ]);
    expect(sent(send)).toMatchObject({
      model: "a-model",
      store: false,
      input: [{ content: [{ type: "input_text" }, { type: "input_image" }] }],
      text: { format: { type: "json_schema", strict: true } },
    });
  });

  it("sends Anthropic its own shape", async () => {
    const send = answering(new Response("event: message_start\n\n"));
    expect(await checkAiProvider({ ...entered, provider: "anthropic" }, send)).toEqual({
      ok: true,
    });
    expect(send.mock.calls[0]).toMatchObject([
      "https://api.anthropic.com/v1/messages",
      { headers: { "x-api-key": entered.apiKey } },
    ]);
    expect(sent(send)).toMatchObject({
      stream: true,
      messages: [{ content: [{ type: "text" }, { type: "image" }] }],
    });
  });

  it("asks OpenRouter for the same companies as the worker does", async () => {
    const message = "No endpoints found matching your data policy (Free model training).";
    const send = answering(refusal(404, message));
    expect(await checkAiProvider({ ...entered, provider: "openrouter" }, send)).toEqual({
      ok: false,
      problem: "data_policy",
      status: 404,
      detail: message,
    });
    expect(sent(send)).toMatchObject({
      provider: { require_parameters: true },
      response_format: { type: "json_schema" },
    });
  });

  it("keeps OpenRouter from companies that train, when the administrator says so", async () => {
    const send = answering(Response.json({ choices: [{}] }));
    const request = { ...entered, provider: "openrouter", allowTraining: false } as const;
    expect(await checkAiProvider(request, send)).toEqual({ ok: true });
    expect(sent(send)).toMatchObject({
      provider: { data_collection: "deny", require_parameters: true },
    });
  });

  it.each([
    ["openai", 401, "Incorrect API key provided", "bad_key"],
    ["openai", 404, "The model does not exist", "unknown_model"],
    ["openai", 429, "You exceeded your quota: insufficient_quota", "no_credit"],
    ["openai", 429, "Slow down", "rate_limit"],
    ["gemini", 400, "API key not valid. Please pass a valid API key.", "bad_key"],
    ["openrouter", 402, "Insufficient credits", "no_credit"],
    ["compatible", 400, "this model does not support image input", "no_pictures"],
    ["compatible", 400, "response_format is unavailable", "rejected"],
    ["anthropic", 500, "Internal server error", "no_answer"],
  ] as const)("tells what %s means with %i: %s", async (provider, status, message, problem) => {
    const request = { ...entered, provider, baseUrl: "http://host/v1/" };
    expect(await checkAiProvider(request, answering(refusal(status, message)))).toEqual({
      ok: false,
      problem,
      status,
      detail: message,
    });
  });

  it("sees a failure inside a successful answer", async () => {
    const answer = Response.json({ error: { code: 402, message: "Insufficient credits" } });
    expect(
      await checkAiProvider({ ...entered, provider: "openrouter" }, answering(answer)),
    ).toMatchObject({ ok: false, problem: "no_credit", status: 402 });
  });

  it("never repeats the key", async () => {
    const response = new Response(`bad key ${entered.apiKey}`, { status: 401 });
    expect(
      await checkAiProvider({ ...entered, provider: "openai" }, answering(response)),
    ).toMatchObject({ detail: "bad key ***" });
  });

  it("says when a server cannot be reached", async () => {
    const request = { ...entered, provider: "compatible", baseUrl: "http://host/v1/" } as const;
    const send = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("fetch failed"));
    expect(await checkAiProvider(request, send)).toEqual({
      ok: false,
      problem: "no_answer",
      status: null,
      detail: "fetch failed",
    });
    expect(send.mock.calls[0]?.[0]).toBe("http://host/v1/chat/completions");
  });
});
