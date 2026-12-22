import katex from "katex";
// Chemistry notation, such as \ce{H2O}.
import "katex/contrib/mhchem";

/**
 * KaTeX builds this HTML itself and, without `trust`, allows no links, styles or scripts from the
 * formula, so it is safe to insert. A formula it cannot read is shown as it was typed.
 */
export const renderFormula = (latex: string, displayMode: boolean) =>
  katex.renderToString(latex, { displayMode, throwOnError: false, maxExpand: 100, maxSize: 20 });
