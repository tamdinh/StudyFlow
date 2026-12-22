"use client";

import { mergeAttributes, Node } from "@tiptap/core";
import { Subscript } from "@tiptap/extension-subscript";
import { Superscript } from "@tiptap/extension-superscript";
import { TableKit } from "@tiptap/extension-table";
import { StarterKit } from "@tiptap/starter-kit";
import { renderFormula } from "@/lib/katex";
import { questionImagePath } from "@/lib/question-image";

/** Formulas are kept as LaTeX and only shown as mathematics. */
const formula = (name: "inlineMath" | "blockMath") => {
  const isBlock = name === "blockMath";
  const tag = isBlock ? "div" : "span";
  return Node.create({
    name,
    group: isBlock ? "block" : "inline",
    inline: !isBlock,
    atom: true,
    addAttributes: () => ({
      latex: {
        default: "",
        parseHTML: (element: HTMLElement) => element.getAttribute("data-latex"),
        renderHTML: ({ latex }: { latex?: string }) => ({ "data-latex": latex }),
      },
    }),
    parseHTML: () => [{ tag: `${tag}[data-type="${name}"]` }],
    renderHTML: ({ HTMLAttributes }) => [
      tag,
      mergeAttributes(HTMLAttributes, { "data-type": name }),
    ],
    renderText: ({ node }) => String(node.attrs.latex),
    addNodeView:
      () =>
      ({ node }) => {
        const dom = document.createElement(tag);
        dom.innerHTML = renderFormula(String(node.attrs.latex), isBlock);
        return { dom };
      },
  });
};

/** A gap in a fill-in-the-blank question. Styles number it. */
const Blank = Node.create({
  name: "blank",
  group: "inline",
  inline: true,
  atom: true,
  addAttributes: () => ({
    id: {
      default: "",
      // A pasted copy would share its answer with the original, so gaps are not read from HTML.
      rendered: false,
    },
  }),
  renderHTML: () => ["span", { class: "blank" }],
});

const Picture = Node.create({
  name: "image",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes: () => ({
    assetId: {
      default: null,
      parseHTML: (element: HTMLElement) => element.getAttribute("data-asset-id"),
      renderHTML: ({ assetId }: { assetId?: string }) => ({
        "data-asset-id": assetId,
        src: assetId && questionImagePath(assetId),
      }),
    },
    alt: { default: "" },
  }),
  // Only pictures that were uploaded here. Others would load from another site.
  parseHTML: () => [{ tag: "img[data-asset-id]" }],
  renderHTML: ({ HTMLAttributes }) => ["img", HTMLAttributes],
});

/** What the editor can produce is what `richTextSchema` accepts; a test compares the two. */
export const richTextExtensions = [
  StarterKit.configure({
    heading: { levels: [2, 3] },
    blockquote: false,
    horizontalRule: false,
    link: false,
  }),
  Subscript,
  Superscript,
  TableKit.configure({ table: { resizable: false } }),
  formula("inlineMath"),
  formula("blockMath"),
  Blank,
  Picture,
];
