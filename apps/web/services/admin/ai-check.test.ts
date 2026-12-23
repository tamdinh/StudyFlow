import { describe, expect, it, vi } from "vitest";
import { checkAiProvider } from "./ai-check";

const answering = (...responses: Response[]) => {
  const send = vi.fn<typeof fetch>();
  for (const response of responses) send.mockResolvedValueOnce(response);
  return send;
};
const status = (code: number) => new Response(null, { status: code });
const models = (...ids: string[]) => Response.json({ data: ids.map((id) => ({ id })) });

const entered = { apiKey: "key", model: "a-model", baseUrl: "" };

describe("testing a connection", () => {
  it("asks the provider for the model, with the key in its own header", async () => {
    const send = answering(status(200), status(200));
    expect(await checkAiProvider({ ...entered, provider: "openai" }, send)).toBe("ok");
    expect(await checkAiProvider({ ...entered, provider: "anthropic" }, send)).toBe("ok");
    expect(send.mock.calls[0]).toMatchObject([
      "https://api.openai.com/v1/models/a-model",
      { headers: { authorization: "Bearer key" }, redirect: "error" },
    ]);
    expect(send.mock.calls[1]).toMatchObject([
      "https://api.anthropic.com/v1/models/a-model",
      { headers: { "x-api-key": "key" } },
    ]);
  });

  it.each([
    ["openai", 401, "bad_key"],
    ["openai", 404, "unknown_model"],
    ["openai", 400, "no_answer"],
    ["gemini", 400, "bad_key"],
    ["anthropic", 500, "no_answer"],
  ] as const)("tells what %s means with %i", async (provider, code, result) => {
    expect(await checkAiProvider({ ...entered, provider }, answering(status(code)))).toBe(result);
  });

  it("asks OpenRouter about the key, and then for its list", async () => {
    const request = { ...entered, provider: "openrouter" } as const;
    expect(await checkAiProvider(request, answering(status(401)))).toBe("bad_key");
    expect(await checkAiProvider(request, answering(status(200), models("a-model")))).toBe("ok");
    expect(await checkAiProvider(request, answering(status(200), models("b")))).toBe(
      "unknown_model",
    );
  });

  it("looks in the list of a server of one's own", async () => {
    const request = { ...entered, provider: "compatible", baseUrl: "http://host/v1/" } as const;
    const send = answering(models("a-model"));
    expect(await checkAiProvider(request, send)).toBe("ok");
    expect(send.mock.calls[0]?.[0]).toBe("http://host/v1/models");
    expect(await checkAiProvider(request, answering(new Response("<html>")))).toBe("no_answer");
    const unreachable = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("fetch failed"));
    expect(await checkAiProvider(request, unreachable)).toBe("no_answer");
  });
});
