import { describe, expect, it } from "vitest";
import { hasRecentPassword } from ".";

const now = Date.UTC(2027, 0, 1);
const claims = (amr: unknown) => ({
  sub: "00000000-0000-4000-8000-00000000000a",
  role: "authenticated" as const,
  amr,
});
const entry = (method: string, secondsAgo: number) => ({
  method,
  timestamp: now / 1000 - secondsAgo,
});

describe("hasRecentPassword", () => {
  it("accepts a password entered in the last five minutes", () => {
    expect(hasRecentPassword(claims([entry("password", 299)]), now)).toBe(true);
  });

  it.each([[[entry("password", 301)]], [[entry("recovery", 1)]], [[]], [undefined], ["password"]])(
    "refuses %j",
    (amr) => {
      expect(hasRecentPassword(claims(amr), now)).toBe(false);
    },
  );
});
