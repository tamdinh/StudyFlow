import type { AskedQuestion } from "@studyflow/database/schema";
import { answersOf, importTextFromRich, type SimpleContent } from "@studyflow/question-schema";
import type { SheetRow } from "@/services/imports/answers";

/** The types whose answer a language model can suggest: matching and ordering are set in the editor. */
const suggestable: SimpleContent["type"][] = [
  "single_choice",
  "multiple_choice",
  "true_false",
  "fill_blank",
  "numeric",
  "short_answer",
];

/** Whether a line of the sheet has no answer yet, and could get a suggestion. */
export const canSuggest = ({ body, isLocked }: SheetRow) =>
  !isLocked && suggestable.includes(body.content.type) && answersOf(body).length === 0;

/**
 * The subject of most of the questions that can be asked about, or else of most of the sheet. It picks
 * the model, unless the owner says otherwise.
 */
export function mainSubject(rows: SheetRow[]): string | null {
  const open = rows.filter(canSuggest);
  const counts = new Map<string, number>();
  for (const { subjectId } of open.length ? open : rows) {
    counts.set(subjectId, (counts.get(subjectId) ?? 0) + 1);
  }
  return [...counts].sort(([, a], [, b]) => b - a)[0]?.[0] ?? null;
}

/** A line of the sheet, written out for a language model. */
export function askedOf({ key, label, pageNumber, passage, body }: SheetRow): AskedQuestion {
  const { content } = body;
  return {
    key,
    number: label,
    page: pageNumber,
    type: content.type,
    passage: passage && importTextFromRich(passage),
    prompt: importTextFromRich(content.prompt),
    options:
      "options" in content
        ? content.options.map((option) => importTextFromRich(option.content))
        : [],
    unit: content.type === "numeric" ? content.unit : "",
  };
}

/**
 * Equal while a question says the same, so that a suggestion for an older wording is not shown. Not
 * the type: it follows the answer, as when a number makes a short answer numeric.
 */
export const wordingOf = ({ passage, prompt, options, unit }: AskedQuestion) =>
  JSON.stringify([passage, prompt, options, unit]);
