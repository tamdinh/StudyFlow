/**
 * A score on the scale of 10 that Vietnamese schools use, such as "8,5". Only full marks are shown
 * as 10.
 */
export function outOfTen(score: number, maxScore: number): string {
  if (maxScore <= 0) return "0";
  const rounded = Math.round((score / maxScore) * 1000) / 100;
  const shown = score < maxScore ? Math.min(rounded, 9.99) : rounded;
  return shown.toLocaleString("vi-VN", { maximumFractionDigits: 2 });
}

/** Words for a child about a score, for when nobody wrote any. */
export function praiseOf(score: number, maxScore: number): 0 | 1 | 2 | 3 {
  const share = maxScore > 0 ? score / maxScore : 0;
  if (share >= 0.9) return 0;
  if (share >= 0.7) return 1;
  return share >= 0.5 ? 2 : 3;
}
