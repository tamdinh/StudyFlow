import type { QuestionBody, QuestionContent } from "./question.ts";
import { imageIds, walk, type RichText } from "./rich-text.ts";

const inlineTypes = new Set(["text", "inlineMath", "blank", "hardBreak"]);

/** The words of a document on one line, for lists and search. Formulas appear as LaTeX, pictures as their description. */
export function plainText(doc: RichText): string {
  let text = "";
  for (const node of walk(doc)) {
    if (!inlineTypes.has(node.type)) text += " ";
    if ("text" in node) text += node.text;
    else if (node.type === "hardBreak") text += " ";
    else if (node.type === "blank") text += "____";
    else if ("attrs" in node && node.attrs && "latex" in node.attrs) text += node.attrs.latex;
    else if ("attrs" in node && node.attrs && "alt" in node.attrs) text += node.attrs.alt;
  }
  return text.replace(/\s+/g, " ").trim();
}

export type ExcerptPart = { text: string } | { latex: string };

/** The beginning of a document on one line, with its formulas apart so that they can be drawn. */
export function excerpt(doc: RichText, maxLength = 200): ExcerptPart[] {
  const parts: ExcerptPart[] = [];
  let length = 0;
  for (const node of walk(doc)) {
    if (length >= maxLength) break;
    if ((node.type === "inlineMath" || node.type === "blockMath") && "attrs" in node) {
      const { latex } = node.attrs as { latex: string };
      parts.push({ latex });
      length += latex.length;
      continue;
    }
    const own =
      "text" in node ? node.text : plainText({ type: "doc", content: [node] } as RichText);
    const text = node.type === "text" || node.type === "blank" || node.type === "image" ? own : " ";
    parts.push({ text: text.slice(0, maxLength - length) });
    length += text.length;
  }
  return parts.some((part) => "latex" in part || part.text.trim()) ? parts : [];
}

/** Equal for documents that show the same thing. Empty for one that shows nothing. */
export const fingerprint = (doc: RichText) => [plainText(doc), ...imageIds(doc)].join(" ").trim();

export const isEmptyRichText = (doc: RichText) => fingerprint(doc) === "";

function contentDocs(content: QuestionContent): RichText[] {
  const docs = [content.prompt];
  if ("options" in content) docs.push(...content.options.map((option) => option.content));
  if ("left" in content) docs.push(...[...content.left, ...content.right].map((i) => i.content));
  if ("items" in content) docs.push(...content.items.map((item) => item.content));
  if (content.type === "reading") {
    docs.push(...content.questions.flatMap((question) => contentDocs(question.content)));
  }
  return docs;
}

function keyDocs(key: QuestionBody["answerKey"]): RichText[] {
  const docs = [key.explanation, "sampleAnswer" in key ? key.sampleAnswer : null];
  const own = docs.filter((doc) => doc !== null);
  return key.type === "reading" ? [...own, ...key.answers.flatMap((a) => keyDocs(a.key))] : own;
}

/** Everything a student would read in a question. Never contains the answer key. */
export const questionText = (content: QuestionContent) =>
  contentDocs(content).map(plainText).filter(Boolean).join(" ");

/** The pictures that a student sees in a question. */
export const contentImageIds = (content: QuestionContent) => [
  ...new Set(contentDocs(content).flatMap(imageIds)),
];

/** Every picture that a question uses, in its content or its answer key. */
export const questionImageIds = ({ content, answerKey }: QuestionBody) => [
  ...new Set([...contentDocs(content), ...keyDocs(answerKey)].flatMap(imageIds)),
];

/** Makes search ignore case and Vietnamese accents: "phân số" and "Phan so" are the same. */
export const normalizeForSearch = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
