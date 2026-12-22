import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkHealth } from ".";

describe("checkHealth", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("is ok when the database answers", async () => {
    expect(await checkHealth(() => Promise.resolve())).toEqual({
      status: "ok",
      checks: { database: "ok" },
    });
  });

  it("is unavailable, without the reason, when the database fails", async () => {
    const health = await checkHealth(() => Promise.reject(new Error("password rejected")));
    expect(health).toEqual({ status: "unavailable", checks: { database: "unavailable" } });
    expect(console.error).toHaveBeenCalledOnce();
  });

  it("is unavailable when the database does not answer in time", async () => {
    const health = await checkHealth(() => new Promise(() => {}), 10);
    expect(health.status).toBe("unavailable");
  });
});
