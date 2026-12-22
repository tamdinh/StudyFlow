import type { ExcerptPart } from "@studyflow/question-schema";
import { getMessages } from "@/lib/i18n";
import { renderFormula } from "@/lib/katex";

/** The beginning of a question on one line, with its formulas drawn. */
export function Excerpt({ parts }: { parts: ExcerptPart[] }) {
  if (parts.length === 0) return getMessages().questions.emptyExcerpt;
  return parts.map((part, index) =>
    "latex" in part ? (
      <span key={index} dangerouslySetInnerHTML={{ __html: renderFormula(part.latex, false) }} />
    ) : (
      part.text
    ),
  );
}
