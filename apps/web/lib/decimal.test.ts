import { expect, it } from "vitest";
import { formatDecimal, parseDecimal } from "./decimal";

it.each([
  ["3,5", 3.5],
  ["3.5", 3.5],
  [" -0,25 ", -0.25],
  ["−2", -2],
  ["0", 0],
  ["", null],
  ["1.234,5", null],
  ["1e5", null],
  ["1/2", null],
])("reads %j as %j", (text, value) => {
  expect(parseDecimal(text)).toBe(value);
});

it("writes numbers the way it reads them", () => {
  for (const value of [0, 0.1, -12345.678]) expect(parseDecimal(formatDecimal(value))).toBe(value);
  expect(formatDecimal(null)).toBe("");
});
