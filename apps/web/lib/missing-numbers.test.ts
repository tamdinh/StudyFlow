import { expect, it } from "vitest";
import { missingNumbers } from "./missing-numbers";

it.each([
  [["1", "2", "3"], []],
  [
    ["1", "2", "5"],
    [3, 4],
  ],
  [["2", "3"], [1]],
  [["41", "42", "44"], [43]],
  [["1", "2", "1", "2", "4"], [3]],
  [["1", null, "2a", "2"], []],
  [[], []],
])("finds the questions that are missing in %j", (labels, expected) => {
  expect(missingNumbers(labels)).toEqual(expected);
});
