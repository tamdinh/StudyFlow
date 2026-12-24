import { describe, expect, it } from "vitest";
import { richTextFromImport } from "./from-text.ts";
import { importTextFromRich } from "./to-text.ts";

describe("importTextFromRich", () => {
  it("keeps formulas, raised text, pictures and tables", () => {
    const text = [
      "Tính $\\frac{1}{2} + 3$ cm<sup>2</sup>",
      "$$x^2 = 4$$",
      "![](0b6f8a1e-7c3d-4a52-9f0e-1d2c3b4a5968)",
      "| x | y |",
      "| 1 | 2 |",
    ].join("\n");
    expect(importTextFromRich(richTextFromImport(text))).toBe(text);
  });

  it("writes gaps again as they were typed", () => {
    expect(importTextFromRich(richTextFromImport("2 + ___ = 5", []))).toBe("2 + ___ = 5");
  });
});
