import { describe, expect, it } from "vitest";
import { renderFormula } from "./katex";

/** The LaTeX that was drawn, which KaTeX keeps beside the drawing for screen readers. */
const drawn = (latex: string) =>
  /<annotation encoding="application\/x-tex">(.*?)<\/annotation>/s.exec(
    renderFormula(latex, false),
  )?.[1];

describe("renderFormula", () => {
  it("draws fractions, also nested ones, in full size", () => {
    expect(drawn(String.raw`\frac{1}{4+\frac{9}{7+\tfrac53}}`)).toBe(
      String.raw`\dfrac{1}{4+\dfrac{9}{7+\dfrac53}}`,
    );
  });

  it("leaves fractions in exponents and indices small", () => {
    expect(drawn(String.raw`x^{\frac{1}{2}} + a_ {\frac{n}{\frac{2}{3}}} + \frac{1}{2}`)).toBe(
      String.raw`x^{\frac{1}{2}} + a_ {\frac{n}{\frac{2}{3}}} + \dfrac{1}{2}`,
    );
    expect(drawn(String.raw`e^\frac12 \frac{x^{2}}{3}`)).toBe(
      String.raw`e^\frac12 \dfrac{x^{2}}{3}`,
    );
  });

  it("does not take escaped braces and underscores for groups and indices", () => {
    expect(drawn(String.raw`\{ \_ \frac{1}{2} \}`)).toBe(String.raw`\{ \_ \dfrac{1}{2} \}`);
  });
});
