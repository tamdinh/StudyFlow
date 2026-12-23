import { describe, expect, it } from "vitest";
import { findSheet, type Corner } from "./find-sheet";

const WIDTH = 120;
const HEIGHT = 160;

/** A camera picture of a table, with shapes on it. Later shapes cover earlier ones. */
function picture(...shapes: { corners: Corner[]; grey: number }[]) {
  const pixels = new Uint8Array(WIDTH * HEIGHT).fill(60);
  for (const { corners, grey } of shapes) {
    for (let y = 0; y < HEIGHT; y += 1) {
      for (let x = 0; x < WIDTH; x += 1) {
        const sides = corners.map((from, index) => {
          const to = corners[(index + 1) % corners.length]!;
          return (to.x - from.x) * (y - from.y) - (to.y - from.y) * (x - from.x);
        });
        if (sides.every((side) => side >= 0)) pixels[y * WIDTH + x] = grey;
      }
    }
  }
  return pixels;
}

const box = (x: number, y: number, width: number, height: number, grey: number) => ({
  corners: [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ],
  grey,
});
const tilted = [
  { x: 20, y: 18 },
  { x: 100, y: 28 },
  { x: 108, y: 145 },
  { x: 12, y: 138 },
];

describe("finding a sheet of paper", () => {
  it("finds the four corners of a tilted page, whatever is printed on it", () => {
    const sheet = findSheet(
      picture({ corners: tilted, grey: 220 }, box(30, 50, 60, 6, 30), box(30, 70, 50, 30, 40)),
      WIDTH,
      HEIGHT,
    );
    expect(sheet).not.toBeNull();
    sheet!.forEach((corner, index) => {
      expect(corner.x).toBeCloseTo(tilted[index]!.x / WIDTH, 1);
      expect(corner.y).toBeCloseTo(tilted[index]!.y / HEIGHT, 1);
    });
  });

  it("says nothing when part of the page is outside the picture", () => {
    expect(findSheet(picture(box(20, 30, 80, 130, 220)), WIDTH, HEIGHT)).toBeNull();
  });

  it("says nothing without a page", () => {
    expect(findSheet(picture(), WIDTH, HEIGHT)).toBeNull();
    // Too small to read, as from far away.
    expect(findSheet(picture(box(40, 60, 30, 40, 220)), WIDTH, HEIGHT)).toBeNull();
    // Bright, but no rectangle.
    const cross = picture(box(50, 10, 20, 140, 220), box(10, 70, 100, 20, 220));
    expect(findSheet(cross, WIDTH, HEIGHT)).toBeNull();
    // A table that is only a little lighter in one place.
    expect(findSheet(picture(box(20, 30, 80, 100, 80)), WIDTH, HEIGHT)).toBeNull();
  });
});
