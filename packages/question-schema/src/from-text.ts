import { newPartId } from "./ids.ts";
import {
  emptyRichText,
  type BlockNode,
  type InlineNode,
  type RichText,
  type markSchema,
} from "./rich-text.ts";
import type { z } from "zod";

/** Collects the ids of the gaps found, in reading order. Without it, `___` stays as it is. */
type BlankIds = string[];

/**
 * Turns `$...$` into formulas and, for fill-in-the-blank questions, `___` into gaps. As in Pandoc,
 * a dollar sign next to a space or before a digit is money: "$5 and $10" has no formula.
 */
export function inlineFromText(text: string, blankIds?: BlankIds): InlineNode[] {
  const pattern = /\$(?=\S)([^$\n]*[^$\s])\$(?!\d)|_{3,}/g;
  const nodes: InlineNode[] = [];
  let end = 0;
  const addText = (part: string) => part && nodes.push({ type: "text", text: part });
  for (const match of text.matchAll(pattern)) {
    const latex = match[1];
    if (latex === undefined && !blankIds) continue;
    addText(text.slice(end, match.index));
    end = match.index + match[0].length;
    if (latex !== undefined) nodes.push({ type: "inlineMath", attrs: { latex } });
    else {
      const id = newPartId();
      blankIds?.push(id);
      nodes.push({ type: "blank", attrs: { id } });
    }
  }
  addText(text.slice(end));
  return nodes;
}

type Mark = z.infer<typeof markSchema>;
const markOfTag: Record<string, Mark["type"]> = {
  b: "bold",
  i: "italic",
  u: "underline",
  sup: "superscript",
  sub: "subscript",
};

/** The same, with `<b>`, `<i>`, `<u>`, `<sup>` and `<sub>`. Any other tag is ordinary text. */
function markedInline(text: string, blankIds?: BlankIds): InlineNode[] {
  const active = new Set<Mark["type"]>();
  return inlineFromText(text, blankIds).flatMap((node): InlineNode[] => {
    if (node.type !== "text") return [node];
    return node.text.split(/(<\/?(?:b|i|u|sup|sub)>)/).flatMap((part): InlineNode[] => {
      const tag = /^<(\/?)(\w+)>$/.exec(part);
      const mark = tag && markOfTag[tag[2]!];
      if (mark) {
        if (tag[1]) active.delete(mark);
        else active.add(mark);
        return [];
      }
      if (!part) return [];
      const marks = [...active].map((type) => ({ type }));
      return [{ type: "text", text: part, ...(marks.length > 0 && { marks }) }];
    });
  });
}

const paragraph = (text: string, blankIds?: BlankIds): BlockNode => {
  const content = markedInline(text.trim(), blankIds);
  return content.length > 0 ? { type: "paragraph", content } : { type: "paragraph" };
};

const isRow = (line: string) => /^\|.*\|$/.test(line.trim()) && line.trim().length > 2;
const isRule = (line: string) => isRow(line) && /^[|\s:-]+$/.test(line) && line.includes("-");
const cellsOf = (line: string) =>
  line
    .trim()
    .slice(1, -1)
    .split(/(?<!\\)\|/)
    .map((cell) => cell.replaceAll("\\|", "|").trim());

/** `---:` is at the right and `:---:` in the middle, as in Markdown. */
const alignOf = (rule: string) =>
  rule.endsWith(":") ? (rule.startsWith(":") ? "center" : "right") : undefined;

/**
 * A rule above the first row says where the table stands, and one below says on which side of its
 * cells the text of each column is. The rule below the first row makes that one the header.
 */
function table(lines: string[], blankIds?: BlankIds): BlockNode {
  const first = lines.findIndex((line) => !isRule(line));
  const place = first > 0 ? alignOf(cellsOf(lines[0]!)[0]!) : undefined;
  const body = lines.slice(Math.max(0, first));
  const hasHeader = body.length > 1 && isRule(body[1]!);
  const columns = body.findLast(isRule);
  const aligns = columns ? cellsOf(columns).map(alignOf) : [];
  const cell = (text: string, column: number): BlockNode => {
    const node = paragraph(text, blankIds);
    const align = aligns[column];
    return align && node.type === "paragraph" ? { ...node, attrs: { align } } : node;
  };
  const rows = body.filter((line) => !isRule(line)).map(cellsOf);
  const width = Math.min(50, Math.max(...rows.map((row) => row.length)));
  return {
    type: "table",
    ...(place && { attrs: { align: place } }),
    content: rows.slice(0, 100).map((row, index) => ({
      type: "tableRow",
      content: Array.from({ length: width }, (_, column) => ({
        type: hasHeader && index === 0 ? "tableHeader" : "tableCell",
        content: [cell(row[column] ?? "", column)],
      })),
    })),
  };
}

/**
 * Reads the notation in which an imported document arrives: plain lines with `$latex$`, a line of
 * `$$latex$$`, `![](asset id)` for a picture, rows of `| a | b |` for a table, and the tags above.
 * What does not follow it stays as text, so nothing gets lost.
 */
export function richTextFromImport(text: string, blankIds?: BlankIds): RichText {
  const lines = text.normalize("NFC").replace(/\r\n?/g, "\n").trim().split("\n");
  const content: BlockNode[] = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!;
    if (isRow(line)) {
      const rows = [line];
      while (index + 1 < lines.length && isRow(lines[index + 1]!)) rows.push(lines[++index]!);
      if (rows.some((row) => !isRule(row))) content.push(table(rows, blankIds));
      continue;
    }
    const math = /^\s*\$\$(.+)\$\$\s*$/.exec(line)?.[1]?.trim();
    if (math) {
      content.push({ type: "blockMath", attrs: { latex: math } });
      continue;
    }
    if (!line.trim()) continue;
    for (const part of line.split(/(!\[\]\([0-9a-f-]{36}\))/)) {
      const assetId = /^!\[\]\((.+)\)$/.exec(part)?.[1];
      if (assetId) content.push({ type: "image", attrs: { assetId, alt: "" } });
      else if (part.trim()) content.push(paragraph(part, blankIds));
    }
  }
  return content.length > 0 ? { type: "doc", content } : emptyRichText();
}
