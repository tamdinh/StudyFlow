import type { PageRegion } from "@studyflow/database/schema";

/** A place on a page, as shares of its width and height. */
export type Point = { x: number; y: number };

/** Smaller than this is a touch, not a frame. */
const SMALLEST = 0.02;

const within = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** The frame from one corner to the opposite one, or null when they are too close. */
export function areaBetween(from: Point, to: Point): PageRegion | null {
  const x = within(Math.min(from.x, to.x), 0, 1);
  const y = within(Math.min(from.y, to.y), 0, 1);
  const width = within(Math.max(from.x, to.x), 0, 1) - x;
  const height = within(Math.max(from.y, to.y), 0, 1) - y;
  return width >= SMALLEST && height >= SMALLEST ? { x, y, width, height } : null;
}

/** Moves the frame, or its right and lower edge, without leaving the page. */
export function moveArea(area: PageRegion, by: Point, resize: boolean): PageRegion {
  if (resize) {
    return {
      ...area,
      width: within(area.width + by.x, SMALLEST, 1 - area.x),
      height: within(area.height + by.y, SMALLEST, 1 - area.y),
    };
  }
  return {
    ...area,
    x: within(area.x + by.x, 0, 1 - area.width),
    y: within(area.y + by.y, 0, 1 - area.height),
  };
}
