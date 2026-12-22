import { expect, it } from "vitest";
import { pathAfterLogin } from "./invite-path";

const token = "a".repeat(43);

it("returns to an invitation after logging in", () => {
  expect(pathAfterLogin(`/invite/${token}`)).toBe(`/invite/${token}`);
});

it.each([
  undefined,
  ["/invite/x", "/invite/y"],
  token,
  "https://example.com",
  `//example.com/invite/${token}`,
  `/invite/${token}/../../account`,
  "/invite/short",
])("goes to the dashboard instead of %j", (next) => {
  expect(pathAfterLogin(next)).toBe("/dashboard");
});
