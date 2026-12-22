import { expect, it } from "vitest";
import { formatDateTime, fromLocalInput, toLocalInput } from "./dates";

it("reads and writes the time in Vietnam, wherever the server is", () => {
  const date = new Date("2026-01-31T18:30:00Z");
  expect(toLocalInput(date)).toBe("2026-02-01T01:30");
  expect(fromLocalInput("2026-02-01T01:30")).toEqual(date);
  expect(formatDateTime(date)).toContain("01:30");
  expect(toLocalInput(null)).toBe("");
  expect(fromLocalInput("")).toBeNull();
  expect(fromLocalInput("2026-13-01T01:30")).toBeNull();
});
