import { z } from "zod";
import { partIdSchema } from "./ids.ts";
import { languages } from "./language.ts";

/**
 * Structured content, as a strict subset of the JSON that Tiptap produces, so the editor needs no
 * conversion. Unknown node types are refused and unknown attributes dropped: whatever renders this
 * can rely on the shape, wherever the content came from.
 */

export const markSchema = z.object({
  type: z.enum(["bold", "italic", "underline", "strike", "code", "superscript", "subscript"]),
});

const latexSchema = z.string().min(1).max(2000);

const textSchema = z.object({
  type: z.literal("text"),
  text: z.string().min(1).max(20_000),
  marks: z.array(markSchema).max(7).optional(),
});

export const inlineSchema = z.discriminatedUnion("type", [
  textSchema,
  z.object({ type: z.literal("hardBreak") }),
  z.object({ type: z.literal("inlineMath"), attrs: z.object({ latex: latexSchema }) }),
  /** A gap to fill in. Only fill-in-the-blank questions use it; the answer is in the answer key. */
  z.object({ type: z.literal("blank"), attrs: z.object({ id: partIdSchema }) }),
]);
export type InlineNode = z.infer<typeof inlineSchema>;

const inlineContent = z.array(inlineSchema).max(1000).optional();

/** Left is what a block has without one. */
const align = z.enum(["left", "center", "right"]).nullish();

/**
 * How a paragraph or a heading is shown. `lang` overrides what `languageOf` would conclude from its
 * words. Content from before these attributes has none.
 */
const textAttributes = {
  align,
  lang: z.enum(languages).nullish(),
};

const paragraphSchema = z.object({
  type: z.literal("paragraph"),
  attrs: z
    .object(textAttributes)
    // The editor gives every paragraph these, mostly with nothing in them.
    .transform((attrs) => (attrs.align || attrs.lang ? attrs : undefined))
    .optional(),
  content: inlineContent,
});

const listItemSchema = z.object({
  type: z.literal("listItem"),
  get content() {
    return z.array(blockSchema).min(1).max(100);
  },
});

const cellSchema = z.object({
  type: z.enum(["tableCell", "tableHeader"]),
  attrs: z
    .object({
      colspan: z.number().int().min(1).max(50).default(1),
      rowspan: z.number().int().min(1).max(100).default(1),
    })
    .optional(),
  get content() {
    return z.array(blockSchema).min(1).max(100);
  },
});

export const blockSchema = z.discriminatedUnion("type", [
  paragraphSchema,
  z.object({
    type: z.literal("heading"),
    attrs: z.object({ level: z.union([z.literal(2), z.literal(3)]), ...textAttributes }),
    content: inlineContent,
  }),
  z.object({ type: z.literal("bulletList"), content: z.array(listItemSchema).min(1).max(200) }),
  z.object({
    type: z.literal("orderedList"),
    attrs: z.object({ start: z.number().int().min(0).max(10_000).default(1) }).optional(),
    content: z.array(listItemSchema).min(1).max(200),
  }),
  z.object({ type: z.literal("codeBlock"), content: z.array(textSchema).max(100).optional() }),
  z.object({ type: z.literal("blockMath"), attrs: z.object({ latex: latexSchema }) }),
  /** A picture. The id is of a row in `question_assets`; whoever renders it knows the address. */
  z.object({
    type: z.literal("image"),
    attrs: z.object({
      assetId: z.uuid(),
      alt: z.string().trim().max(300).default(""),
      align,
      /** Percent of the room for the text. Without it, the picture's own size. */
      width: z.number().int().min(10).max(100).nullish(),
    }),
  }),
  z.object({
    type: z.literal("table"),
    /** Where it stands. The text of a cell is aligned by its paragraphs. */
    attrs: z
      .object({ align })
      // The editor gives every table this, mostly with nothing in it.
      .transform((attrs) => (attrs.align ? attrs : undefined))
      .optional(),
    content: z
      .array(
        z.object({
          type: z.literal("tableRow"),
          content: z.array(cellSchema).max(50),
        }),
      )
      .min(1)
      .max(100),
  }),
]);
export type BlockNode = z.infer<typeof blockSchema>;

export const richTextSchema = z.object({
  type: z.literal("doc"),
  content: z.array(blockSchema).min(1).max(500),
});
export type RichText = z.infer<typeof richTextSchema>;

export const emptyRichText = (): RichText => ({ type: "doc", content: [{ type: "paragraph" }] });

/** One paragraph for each line. */
export function richTextFromPlain(text: string): RichText {
  return {
    type: "doc",
    content: text
      .replace(/\r\n?/g, "\n")
      .split("\n")
      .map((line) =>
        line.trim()
          ? { type: "paragraph", content: [{ type: "text", text: line.trim() }] }
          : { type: "paragraph" },
      ),
  };
}

type AnyNode = BlockNode | InlineNode | { type: string; content?: AnyNode[] };

/** Every node of the document, in reading order. */
export function* walk(node: AnyNode | RichText): Generator<AnyNode> {
  const children = ("content" in node && node.content) || [];
  for (const child of children as AnyNode[]) {
    yield child;
    yield* walk(child);
  }
}

function attributes(doc: RichText, type: string, name: string): string[] {
  const values: string[] = [];
  for (const node of walk(doc)) {
    if (node.type !== type || !("attrs" in node)) continue;
    const value = (node.attrs as Record<string, unknown>)[name];
    if (typeof value === "string") values.push(value);
  }
  return values;
}

/** The gaps of a fill-in-the-blank question, in reading order. */
export const blankIds = (doc: RichText) => attributes(doc, "blank", "id");

export const imageIds = (doc: RichText) => attributes(doc, "image", "assetId");
