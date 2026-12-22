"use client";

import type { RichText } from "@studyflow/question-schema";
import { EditorContent, useEditor } from "@tiptap/react";
import { useContext, useEffect, useId } from "react";
import { getMessages } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { richTextExtensions } from "./rich-text-extensions";
import { ToolsContext } from "./rich-text-tools";

type RichTextEditorProps = {
  label: string;
  /** Read once. Give the editor another `key` to load other content. */
  initial: RichText;
  onChange: (doc: RichText) => void;
  hint?: string;
  /** Smaller, for an option or another short part. */
  compact?: boolean;
  /** Offers gaps, for a fill-in-the-blank question. */
  withBlanks?: boolean;
  hideLabel?: boolean;
  /** The toolbar works on this editor until another one is used. */
  isFirst?: boolean;
};

/** Must be inside `RichTextTools`, which holds its toolbar. */
export function RichTextEditor({
  label,
  initial,
  onChange,
  hint,
  compact = false,
  withBlanks = false,
  hideLabel = false,
  isFirst = false,
}: RichTextEditorProps) {
  const id = useId();
  const tools = useContext(ToolsContext);
  const editor = useEditor({
    extensions: richTextExtensions,
    content: initial,
    // The server has no DOM to render it with.
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: cn("rich-text px-3 py-2", compact ? "min-h-11" : "min-h-28"),
        role: "textbox",
        "aria-multiline": "true",
        "aria-labelledby": `${id}-label`,
        "aria-describedby": `${id}-help`,
      },
      handleDoubleClickOn: (_view, _pos, node) => {
        if (node.type.name !== "inlineMath" && node.type.name !== "blockMath") return false;
        tools?.openFormula();
        return true;
      },
      // The usual shortcut from a text to its toolbar.
      handleKeyDown: (_view, event) => {
        if (event.key !== "F10" || !event.altKey) return false;
        tools?.focusToolbar();
        return true;
      },
    },
    onFocus: ({ editor: focused }) => tools?.use({ editor: focused, withBlanks }),
    // Attributes that the schema does not know are dropped when it is parsed.
    onUpdate: ({ editor: changed }) => onChange(changed.getJSON() as RichText),
  });

  useEffect(() => {
    if (!editor) return;
    if (isFirst) tools?.use({ editor, withBlanks });
    return () => tools?.release(editor);
  }, [editor, isFirst, tools, withBlanks]);

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span
        id={`${id}-label`}
        className={hideLabel ? "sr-only" : "text-sm font-medium"}
        onClick={() => editor?.commands.focus()}
      >
        {label}
      </span>
      <div className="rounded-md border border-input bg-background focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
        {editor ? (
          <EditorContent editor={editor} />
        ) : (
          <div className={compact ? "min-h-11" : "min-h-28"} />
        )}
      </div>
      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
      <span id={`${id}-help`} hidden>
        {hint} {getMessages().questions.toolbar.shortcut}
      </span>
    </div>
  );
}
