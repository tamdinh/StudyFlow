"use client";

import type { RichText } from "@studyflow/question-schema";
import { EditorContent, useEditor } from "@tiptap/react";
import type { EditorView } from "@tiptap/pm/view";
import { useContext, useEffect, useId, useState } from "react";
import { getMessages } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { richTextExtensions } from "./rich-text-extensions";
import { ToolsContext } from "./rich-text-tools";
import { uploadImage } from "./upload-image";

/** The editor's objects have `null` for what a block does not have, which need not be stored. */
function withoutNulls(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutNulls);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, part]) => part !== null)
      .map(([key, part]) => [key, withoutNulls(part)]),
  );
}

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
  const [upload, setUpload] = useState<"pending" | "failed">();

  /** Stores pictures that were pasted or dropped, and puts them where they were meant to go. */
  const addPictures = (view: EditorView, files: FileList | undefined, at?: number) => {
    const pictures = [...(files ?? [])].filter(({ type }) => type.startsWith("image/"));
    if (pictures.length === 0 || !tools?.imagesAllowed) return false;
    setUpload("pending");
    void Promise.all(pictures.map(uploadImage)).then(
      (assetIds) => {
        const nodes = assetIds.map((assetId) => view.state.schema.nodes.image!.create({ assetId }));
        const { from, to } = view.state.selection;
        const position = at === undefined ? null : Math.min(at, view.state.doc.content.size);
        view.dispatch(view.state.tr.replaceWith(position ?? from, position ?? to, nodes));
        setUpload(undefined);
      },
      () => setUpload("failed"),
    );
    return true;
  };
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
      handlePaste: (view, event) => {
        // A copy from a word processor has a picture of the text too. The text is what is wanted.
        if (event.clipboardData?.types.includes("text/plain")) return false;
        return addPictures(view, event.clipboardData?.files);
      },
      handleDrop: (view, event) => {
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
        if (!addPictures(view, event.dataTransfer?.files, at)) return false;
        event.preventDefault();
        return true;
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
    onUpdate: ({ editor: changed }) => onChange(withoutNulls(changed.getJSON()) as RichText),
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
      <p role="status" className={cn("text-sm", upload === "failed" && "text-destructive")}>
        {upload === "pending" && getMessages().questions.toolbar.pasting}
        {upload === "failed" && getMessages().questions.image.failed}
      </p>
      <span id={`${id}-help`} hidden>
        {hint} {getMessages().questions.toolbar.shortcut}
      </span>
    </div>
  );
}
