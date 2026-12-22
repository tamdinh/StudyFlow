import type { BlockNode, InlineNode, RichText } from "@studyflow/question-schema";
import type { ReactNode } from "react";
import { renderFormula } from "@/lib/katex";
import { questionImagePath } from "@/lib/question-image";
import { getMessages } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const markTags = {
  bold: "strong",
  italic: "em",
  underline: "u",
  strike: "s",
  code: "code",
  superscript: "sup",
  subscript: "sub",
} as const;

function Inline({ node }: { node: InlineNode }): ReactNode {
  switch (node.type) {
    case "text":
      return (node.marks ?? []).reduce<ReactNode>((content, { type }) => {
        const Tag = markTags[type];
        return <Tag>{content}</Tag>;
      }, node.text);
    case "hardBreak":
      return <br />;
    case "inlineMath":
      return <Formula latex={node.attrs.latex} />;
    case "blank":
      return (
        <span className="blank" role="img" aria-label={getMessages().questions.blank}>
          {" "}
        </span>
      );
  }
}

function Formula({ latex, block = false }: { latex: string; block?: boolean }) {
  const html = { __html: renderFormula(latex, block) };
  return block ? <div dangerouslySetInnerHTML={html} /> : <span dangerouslySetInnerHTML={html} />;
}

// The content never changes while it is shown, so positions are good keys.
const inlines = (nodes: InlineNode[] = []) =>
  nodes.map((node, index) => <Inline key={index} node={node} />);
const blocks = (nodes: BlockNode[]) =>
  nodes.map((node, index) => <Block key={index} node={node} />);

function Block({ node }: { node: BlockNode }): ReactNode {
  switch (node.type) {
    case "paragraph":
      return <p>{node.content?.length ? inlines(node.content) : <br />}</p>;
    case "heading":
      return node.attrs.level === 2 ? (
        <h3 className="level-2">{inlines(node.content)}</h3>
      ) : (
        <h4 className="level-3">{inlines(node.content)}</h4>
      );
    case "bulletList":
      return (
        <ul>
          {node.content.map((item, index) => (
            <li key={index}>{blocks(item.content)}</li>
          ))}
        </ul>
      );
    case "orderedList":
      return (
        <ol start={node.attrs?.start}>
          {node.content.map((item, index) => (
            <li key={index}>{blocks(item.content)}</li>
          ))}
        </ol>
      );
    case "codeBlock":
      return (
        <pre>
          <code>{node.content?.map(({ text }) => text).join("")}</code>
        </pre>
      );
    case "blockMath":
      return <Formula latex={node.attrs.latex} block />;
    case "image":
      return (
        // The address redirects to private storage, which Next.js cannot optimize.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={questionImagePath(node.attrs.assetId)} alt={node.attrs.alt} loading="lazy" />
      );
    case "table":
      return (
        <div className="overflow-x-auto">
          <table>
            <tbody>
              {node.content.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {row.content.map((cell, cellIndex) => {
                    const Tag = cell.type === "tableHeader" ? "th" : "td";
                    return (
                      <Tag
                        key={cellIndex}
                        colSpan={cell.attrs?.colspan}
                        rowSpan={cell.attrs?.rowspan}
                      >
                        {blocks(cell.content)}
                      </Tag>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
  }
}

/** Shows structured content. Knows nothing about where it is stored. */
export function RichContent({ doc, className }: { doc: RichText; className?: string }) {
  return <div className={cn("rich-text", className)}>{blocks(doc.content)}</div>;
}
