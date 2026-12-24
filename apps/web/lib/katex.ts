import katex from "katex";
// Chemistry notation, such as \ce{H2O}.
import "katex/contrib/mhchem";

/** A command or an escaped character, or any other single character. */
const latexTokens = /\\[a-zA-Z]+|\\[\s\S]|[\s\S]/g;

/**
 * TeX sets a fraction inside a line of text, and each fraction inside another, ever smaller, which is
 * hard to read. Writing them as `\dfrac` keeps their digits as large as the text. Those in an exponent
 * or an index stay small, as printed.
 */
const fullSizeFractions = (latex: string) => {
  // For every open group, whether it belongs to an exponent or index.
  const groups: boolean[] = [];
  let script = false;
  return latex.replace(latexTokens, (token) => {
    if (/^\s$/.test(token)) return token;
    const small = script || (groups.at(-1) ?? false);
    script = token === "^" || token === "_";
    if (token === "{") groups.push(small);
    else if (token === "}") groups.pop();
    else if (!small && (token === "\\frac" || token === "\\tfrac")) return "\\dfrac";
    return token;
  });
};

/**
 * KaTeX builds this HTML itself and, without `trust`, allows no links, styles or scripts from the
 * formula, so it is safe to insert. A formula it cannot read is shown as it was typed.
 */
export const renderFormula = (latex: string, displayMode: boolean) =>
  katex.renderToString(fullSizeFractions(latex), {
    displayMode,
    throwOnError: false,
    maxExpand: 100,
    maxSize: 20,
  });
