import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env/server", () => ({
  getStorageEnv: () => ({
    endpoint: "https://account.r2.example.com",
    bucket: "files",
    accessKeyId: "id",
    secretAccessKey: "secret",
  }),
}));

const { getStorage } = await import("./storage");

const answers = (...statuses: number[]) => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  for (const status of statuses) fetch.mockResolvedValueOnce(new Response(null, { status }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

afterEach(() => vi.unstubAllGlobals());

describe("file storage", () => {
  it("uploads the bytes themselves, so that they are sent with a Content-Length", async () => {
    const fetch = answers(200);
    const body = new Uint8Array([1, 2, 3]);

    await getStorage()?.put("a/b", body, "application/pdf");

    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe("https://account.r2.example.com/files/a/b");
    expect(init?.method).toBe("PUT");
    expect(init?.body).toBe(body);
    expect(new Headers(init?.headers).get("authorization")).toContain("AWS4-HMAC-SHA256");
  });

  it("tries again when the storage has a passing problem", async () => {
    const fetch = answers(503, 204);

    await getStorage()?.delete("a/b");

    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("does not repeat a request that was refused", async () => {
    const fetch = answers(403);

    await expect(getStorage()?.delete("a/b")).rejects.toThrow("403");
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
