import type { BlockNode, InlineNode, RichText } from "./rich-text.ts";

/*
 * The reverse of `richTextFromImport`, for what is sent to a language model: it keeps formulas,
 * tables, gaps and pictures, which `plainText` does not. Other formatting is left out.
 */

const tagOfMark: Record<string, string> = { superscript: "sup", subscript: "sub" };

function inline(nodes: InlineNode[] = []): string {
  return nodes
    .map((node) => {
      switch (node.type) {
        case "text":
          // Raised and lowered text changes what a formula says, as in "x2".
          return (node.marks ?? []).reduce((text, { type }) => {
            const tag = tagOfMark[type];
            return tag ? `<${tag}>${text}</${tag}>` : text;
          }, node.text);
        case "inlineMath":
          return `$${node.attrs.latex}$`;
        case "blank":
          return "___";
        case "hardBreak":
          return "\n";
      }
    })
    .join("");
}

function block(node: BlockNode): string {
  switch (node.type) {
    case "paragraph":
    case "heading":
      return inline(node.content);
    case "codeBlock":
      return (node.content ?? []).map((text) => text.text).join("");
    case "blockMath":
      return `$$${node.attrs.latex}$$`;
    case "image":
      return `![](${node.attrs.assetId})`;
    case "bulletList":
    case "orderedList": {
      const start = node.type === "orderedList" ? (node.attrs?.start ?? 1) : null;
      return node.content
        .map((item, index) => {
          const marker = start === null ? "-" : `${start + index}.`;
          return `${marker} ${blocks(item.content)}`;
        })
        .join("\n");
    }
    case "table":
      return node.content
        .map((row) => {
          const cells = row.content.map((cell) =>
            blocks(cell.content).replace(/\n/g, " ").replaceAll("|", "\\|"),
          );
          return `| ${cells.join(" | ")} |`;
        })
        .join("\n");
  }
}

const blocks = (nodes: BlockNode[]): string => nodes.map(block).filter(Boolean).join("\n");

export const importTextFromRich = (doc: RichText): string => blocks(doc.content);
