import { describe, expect, it } from "vitest";
import { outOfTen, praiseOf } from "./marks";

describe("outOfTen", () => {
  it.each([
    [7, 7, "10"],
    [8.5, 10, "8,5"],
    [2, 3, "6,67"],
    [1.75, 3, "5,83"],
    [0, 4, "0"],
    [1999, 2000, "9,99"],
  ])("shows %d of %d as %s", (score, maxScore, shown) => {
    expect(outOfTen(score, maxScore)).toBe(shown);
  });
});

it("praises by the share of the points", () => {
  expect([10, 7, 5, 2].map((score) => praiseOf(score, 10))).toEqual([0, 1, 2, 3]);
});
