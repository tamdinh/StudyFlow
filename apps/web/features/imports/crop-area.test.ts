import { describe, expect, it } from "vitest";
import { areaBetween, moveArea } from "./crop-area";

describe("the frame for cutting out a picture", () => {
  it("is drawn from any corner, and ends at the edge of the page", () => {
    const area = areaBetween({ x: 0.75, y: 1.4 }, { x: -0.2, y: 0.5 });
    expect(area).toEqual({ x: 0, y: 0.5, width: 0.75, height: 0.5 });
  });

  it("ignores a touch that draws nothing", () => {
    expect(areaBetween({ x: 0.5, y: 0.5 }, { x: 0.51, y: 0.9 })).toBeNull();
  });

  it("moves and grows without leaving the page", () => {
    const area = { x: 0.5, y: 0.25, width: 0.5, height: 0.25 };
    expect(moveArea(area, { x: 0.25, y: -0.5 }, false)).toEqual({ ...area, y: 0 });
    expect(moveArea(area, { x: 0.25, y: 0.25 }, true)).toEqual({ ...area, height: 0.5 });
    expect(moveArea(area, { x: -1, y: -1 }, true)).toEqual({ ...area, width: 0.02, height: 0.02 });
  });
});
