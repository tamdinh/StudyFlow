/**
 * Exams are often in two languages, one paragraph after the other. Which language a paragraph is in
 * comes from its words, unless someone said so in the editor. Whoever shows the question can then
 * leave one of them out.
 */

export const languages = ["vi", "en"] as const;
export type Language = (typeof languages)[number];

const VIETNAMESE = /[ăâđêôơưàảãáạằẳẵắặầẩẫấậèẻẽéẹềểễếệìỉĩíịòỏõóọồổỗốộờởỡớợùủũúụừửữứựỳỷỹýỵ]/i;
/**
 * With this share of words that carry Vietnamese letters, a text is Vietnamese, and with at most the
 * other it is English: an English question may well name a Bình or a Đà Nẵng.
 */
const VIETNAMESE_SHARE = 0.3;
const NAMES_SHARE = 0.15;

/** Null when the words do not tell: a number, a unit, a single word such as a name. */
export function languageOfText(text: string): Language | null {
  // Single letters name points, unknowns and options.
  const words = text.normalize("NFC").match(/\p{L}{2,}/gu) ?? [];
  if (words.length === 0) return null;
  const marked = words.filter((word) => VIETNAMESE.test(word)).length;
  if (marked / words.length >= VIETNAMESE_SHARE) return "vi";
  if (marked / words.length > NAMES_SHARE) return null;
  return words.filter((word) => word.length >= 3).length >= 2 ? "en" : null;
}

type Block = {
  type: string;
  attrs?: object;
  content?: { type: string; text?: string }[];
};

/** Of a paragraph or a heading. Other blocks, such as pictures and tables, are in every language. */
export function languageOf(block: Block): Language | null {
  if (block.type !== "paragraph" && block.type !== "heading") return null;
  const chosen = (block.attrs as { lang?: Language | null } | undefined)?.lang;
  if (chosen) return chosen;
  return languageOfText((block.content ?? []).map(({ text }) => text ?? " ").join(""));
}

/** Whether a document says something in both languages, so that one of them can be left out. */
export function isBilingual(doc: { content: Block[] }): boolean {
  const found = new Set(doc.content.map(languageOf));
  return languages.every((language) => found.has(language));
}

/** Whether any text of a question, or of a list of them, is in two languages. */
export function hasTranslations(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasTranslations);
  if (typeof value !== "object" || value === null) return false;
  if ("type" in value && value.type === "doc" && "content" in value) {
    return isBilingual(value as { content: Block[] });
  }
  return Object.values(value).some(hasTranslations);
}
