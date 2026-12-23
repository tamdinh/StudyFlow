/**
 * Finds a sheet of paper in a camera picture, to tell the person whether all of it is in view.
 * The document worker does the real work of cutting it out, on the full photo.
 */

export type Corner = { x: number; y: number };
/** Top left, top right, bottom right, bottom left. */
export type Sheet = [Corner, Corner, Corner, Corner];

/** The shares of the picture that a sheet has to take up. */
const SMALLEST = 0.25;
const LARGEST = 0.97;

/** The brightness that separates two groups best (Otsu), and how far apart they are. */
function threshold(grey: Uint8Array): { level: number; contrast: number } {
  const counts = new Array<number>(256).fill(0);
  let total = 0;
  for (const value of grey) {
    counts[value]! += 1;
    total += value;
  }
  let below = 0;
  let sum = 0;
  let best = { level: 0, contrast: 0, spread: 0 };
  for (let level = 0; level < 255; level += 1) {
    below += counts[level]!;
    sum += level * counts[level]!;
    const above = grey.length - below;
    if (below === 0 || above === 0) continue;
    const contrast = (total - sum) / above - sum / below;
    const spread = below * above * contrast * contrast;
    if (spread > best.spread) best = { level, contrast, spread };
  }
  return best;
}

/** The pixels of the largest bright area. */
function largestArea(grey: Uint8Array, width: number, level: number): number[] {
  const seen = new Uint8Array(grey.length);
  let largest: number[] = [];
  for (let start = 0; start < grey.length; start += 1) {
    if (seen[start] || grey[start]! <= level) continue;
    seen[start] = 1;
    const area = [start];
    for (let next = 0; next < area.length; next += 1) {
      const at = area[next]!;
      const column = at % width;
      for (const to of [
        column > 0 ? at - 1 : -1,
        column < width - 1 ? at + 1 : -1,
        at - width,
        at + width,
      ]) {
        if (to < 0 || to >= grey.length || seen[to] || grey[to]! <= level) continue;
        seen[to] = 1;
        area.push(to);
      }
    }
    if (area.length > largest.length) largest = area;
  }
  return largest;
}

/**
 * The corners of a bright sheet on something darker, as shares of the picture's width and height,
 * or null when there is none or not all of it is in view. `grey` has one byte for each pixel.
 */
export function findSheet(grey: Uint8Array, width: number, height: number): Sheet | null {
  const { level, contrast } = threshold(grey);
  // A picture of one surface splits into two groups too, but they are alike.
  if (contrast < 40) return null;
  const area = largestArea(grey, width, level);
  if (area.length < grey.length * SMALLEST * 0.7) return null;

  // Of a page that is held roughly upright, the corners reach farthest along the diagonals.
  const corners = [Infinity, -Infinity, -Infinity, Infinity];
  const found = [0, 0, 0, 0];
  const left = new Array<number>(height).fill(width);
  const right = new Array<number>(height).fill(-1);
  for (const at of area) {
    const x = at % width;
    const y = (at - x) / width;
    left[y] = Math.min(left[y]!, x);
    right[y] = Math.max(right[y]!, x);
    const reach = [x + y, x - y, x + y, x - y];
    for (let index = 0; index < 4; index += 1) {
      const isFurther =
        index === 0 || index === 3
          ? reach[index]! < corners[index]!
          : reach[index]! > corners[index]!;
      if (isFurther) {
        corners[index] = reach[index]!;
        found[index] = at;
      }
    }
  }
  const sheet = found.map((at) => ({ x: at % width, y: Math.floor(at / width) })) as Sheet;
  // A corner at the edge of the picture may be where the paper goes on outside it.
  if (sheet.some(({ x, y }) => x < 2 || y < 2 || x > width - 3 || y > height - 3)) return null;

  // Twice the area inside the four corners (the shoelace formula).
  const twice = sheet.reduce((sum, { x, y }, index) => {
    const next = sheet[(index + 1) % 4]!;
    return sum + x * next.y - next.x * y;
  }, 0);
  const inside = Math.abs(twice) / 2;
  if (inside < grey.length * SMALLEST || inside > grey.length * LARGEST) return null;
  // Row by row from edge to edge, so that print on the paper does not count as holes.
  const filled = right.reduce((sum, x, y) => sum + (x < 0 ? 0 : x - left[y]! + 1), 0);
  if (filled < inside * 0.85 || filled > inside * 1.2) return null;
  return sheet.map(({ x, y }) => ({ x: (x + 0.5) / width, y: (y + 0.5) / height })) as Sheet;
}
