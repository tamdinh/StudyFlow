"use client";

import { newPartId } from "@studyflow/question-schema";
import { NodeSelection } from "@tiptap/pm/state";
import { useEditorState, type Editor } from "@tiptap/react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Code,
  Heading,
  ImagePlus,
  Italic,
  List,
  ListOrdered,
  Radical,
  Redo2,
  RectangleEllipsis,
  RemoveFormatting,
  Strikethrough,
  Subscript,
  Superscript,
  Table,
  Underline,
  Undo2,
  WrapText,
  type LucideIcon,
} from "lucide-react";
import { createContext, useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { getMessages } from "@/lib/i18n";
import { FormulaPanel, type Formula } from "./formula-panel";
import { ImagePanel } from "./image-panel";
import { joinLines, selectedImage, setAlign, setLanguage } from "./rich-text-commands";

type Panel = "formula" | "image";
type Target = { editor: Editor; withBlanks: boolean };

type Tools = {
  /** Makes the toolbar work on this editor. */
  use: (target: Target) => void;
  /** Lets go of an editor that is about to disappear. */
  release: (editor: Editor) => void;
  openFormula: () => void;
  focusToolbar: () => void;
  /** Whether pictures can be stored, and so pasted or dropped into a text. */
  imagesAllowed: boolean;
};

export const ToolsContext = createContext<Tools | null>(null);

function selectedFormula(editor: Editor): Formula | null {
  const { selection } = editor.state;
  if (!(selection instanceof NodeSelection)) return null;
  const { type, attrs } = selection.node;
  if (type.name !== "inlineMath" && type.name !== "blockMath") return null;
  return { latex: String(attrs.latex), isBlock: type.name === "blockMath" };
}

/**
 * One toolbar for all the rich text editors inside it. It works on the editor used last, and stays
 * in view and in place, so using an editor never moves the rest of the page.
 */
export function RichTextTools({
  imagesAllowed,
  children,
}: {
  imagesAllowed: boolean;
  children: ReactNode;
}) {
  const [target, setTarget] = useState<Target | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const bar = useRef<HTMLDivElement>(null);

  const use = useCallback((next: Target) => {
    setTarget((current) => {
      if (current?.editor === next.editor) return current;
      setPanel(null);
      return next;
    });
  }, []);
  const release = useCallback((editor: Editor) => {
    setTarget((current) => (current?.editor === editor ? null : current));
  }, []);
  const tools = useMemo(
    () => ({
      use,
      release,
      openFormula: () => setPanel("formula"),
      focusToolbar: () => bar.current?.querySelector("button")?.focus(),
      imagesAllowed,
    }),
    [use, release, imagesAllowed],
  );

  const editor = target?.editor;
  const cancel = () => {
    setPanel(null);
    editor?.commands.focus();
  };
  return (
    <ToolsContext value={tools}>
      <div
        ref={bar}
        className="sticky top-0 z-10 max-h-[70dvh] min-h-11 overflow-y-auto rounded-md border bg-card shadow-sm"
      >
        {target && (
          <Toolbar
            {...target}
            imagesAllowed={imagesAllowed}
            onPanel={(next) => {
              // What is typed while the panel loads must not end up in the text.
              target.editor.commands.blur();
              setPanel(next);
            }}
          />
        )}
        {editor && panel === "formula" && (
          <FormulaPanel
            initial={selectedFormula(editor)}
            onCancel={cancel}
            onDone={({ latex, isBlock }) => {
              setPanel(null);
              editor
                .chain()
                .focus()
                .insertContent({ type: isBlock ? "blockMath" : "inlineMath", attrs: { latex } })
                .run();
            }}
          />
        )}
        {editor && panel === "image" && (
          <ImagePanel
            onCancel={cancel}
            onDone={(attrs) => {
              setPanel(null);
              // A picture that replaces another takes its place and size.
              const old = selectedImage(editor);
              editor
                .chain()
                .focus()
                .insertContent({ type: "image", attrs: { ...old, ...attrs } })
                .run();
            }}
          />
        )}
      </div>
      {children}
    </ToolsContext>
  );
}

type ToolbarProps = Target & { imagesAllowed: boolean; onPanel: (panel: Panel) => void };

type Toggle = { icon: LucideIcon; label: string; isActive: boolean; run: () => boolean };

function Toolbar({ editor, withBlanks, imagesAllowed, onPanel }: ToolbarProps) {
  const text = getMessages().questions.toolbar;
  const languages = getMessages().questions.language.choices;
  const active = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      const image = selectedImage(current);
      const block = image ?? current.state.selection.$from.parent.attrs;
      return {
        bold: current.isActive("bold"),
        italic: current.isActive("italic"),
        underline: current.isActive("underline"),
        strike: current.isActive("strike"),
        superscript: current.isActive("superscript"),
        subscript: current.isActive("subscript"),
        heading: current.isActive("heading"),
        bulletList: current.isActive("bulletList"),
        orderedList: current.isActive("orderedList"),
        codeBlock: current.isActive("codeBlock"),
        table: current.isActive("table"),
        align: (block.align as string | null) ?? "left",
        language: (block.lang as string | null) ?? "",
        image: image && {
          width: image.width as number | null,
          alt: String(image.alt ?? ""),
        },
        canUndo: current.can().undo(),
        canRedo: current.can().redo(),
      };
    },
  });
  const chain = () => editor.chain().focus();
  const marks: Toggle[] = [
    {
      icon: Bold,
      label: text.bold,
      isActive: active.bold,
      run: () => chain().toggleBold().run(),
    },
    {
      icon: Italic,
      label: text.italic,
      isActive: active.italic,
      run: () => chain().toggleItalic().run(),
    },
    {
      icon: Underline,
      label: text.underline,
      isActive: active.underline,
      run: () => chain().toggleUnderline().run(),
    },
    {
      icon: Strikethrough,
      label: text.strike,
      isActive: active.strike,
      run: () => chain().toggleStrike().run(),
    },
    {
      icon: Superscript,
      label: text.superscript,
      isActive: active.superscript,
      run: () => chain().unsetSubscript().toggleSuperscript().run(),
    },
    {
      icon: Subscript,
      label: text.subscript,
      isActive: active.subscript,
      run: () => chain().unsetSuperscript().toggleSubscript().run(),
    },
  ];
  const alignments: Toggle[] = (
    [
      ["left", AlignLeft, text.alignLeft],
      ["center", AlignCenter, text.alignCenter],
      ["right", AlignRight, text.alignRight],
    ] as const
  ).map(([value, icon, label]) => ({
    icon,
    label,
    isActive: active.align === value,
    run: () => setAlign(editor, value),
  }));
  const blocks: Toggle[] = [
    {
      icon: Heading,
      label: text.heading,
      isActive: active.heading,
      run: () => chain().toggleHeading({ level: 2 }).run(),
    },
    {
      icon: List,
      label: text.bulletList,
      isActive: active.bulletList,
      run: () => chain().toggleBulletList().run(),
    },
    {
      icon: ListOrdered,
      label: text.orderedList,
      isActive: active.orderedList,
      run: () => chain().toggleOrderedList().run(),
    },
    {
      icon: Code,
      label: text.code,
      isActive: active.codeBlock,
      run: () => chain().toggleCodeBlock().run(),
    },
  ];
  const insertBlank = () =>
    chain()
      .insertContent([
        { type: "blank", attrs: { id: newPartId() } },
        { type: "text", text: " " },
      ])
      .run();
  const toggles = (group: Toggle[]) =>
    group.map(({ icon, label, isActive, run }) => (
      <Tool key={label} icon={icon} label={label} isActive={isActive} onClick={run} />
    ));

  return (
    <div role="group" aria-label={text.label} className="flex flex-wrap items-center gap-0.5 p-1">
      <Tool
        icon={Undo2}
        label={text.undo}
        disabled={!active.canUndo}
        onClick={() => chain().undo().run()}
      />
      <Tool
        icon={Redo2}
        label={text.redo}
        disabled={!active.canRedo}
        onClick={() => chain().redo().run()}
      />
      <Divider />
      {toggles(marks)}
      <Tool
        icon={RemoveFormatting}
        label={text.clearFormat}
        onClick={() => {
          chain().unsetAllMarks().run();
          setAlign(editor, "left");
        }}
      />
      <Divider />
      {toggles(alignments)}
      <Tool icon={WrapText} label={text.joinLines} onClick={() => joinLines(editor)} />
      <Divider />
      {toggles(blocks)}
      <Tool icon={Radical} label={text.formula} onClick={() => onPanel("formula")} />
      {imagesAllowed && (
        <Tool icon={ImagePlus} label={text.image} onClick={() => onPanel("image")} />
      )}
      {!active.table && (
        <Tool
          icon={Table}
          label={text.table}
          onClick={() => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
        />
      )}
      <NativeSelect
        aria-label={text.language}
        className="h-9 w-auto text-sm"
        value={active.language}
        onChange={(event) => setLanguage(editor, event.target.value || null)}
      >
        <option value="">{text.languageAuto}</option>
        <option value="vi">{languages.vi}</option>
        <option value="en">{languages.en}</option>
      </NativeSelect>
      {withBlanks && (
        <Button variant="outline" size="sm" onClick={insertBlank}>
          <RectangleEllipsis aria-hidden className="size-4" />
          {text.blank}
        </Button>
      )}
      {active.image && (
        <ImageTools
          editor={editor}
          {...active.image}
          onReplace={imagesAllowed ? () => onPanel("image") : undefined}
        />
      )}
      {active.table && (
        <div className="flex w-full flex-wrap gap-1 pt-1">
          {(
            [
              [text.addRow, () => chain().addRowAfter().run()],
              [text.addColumn, () => chain().addColumnAfter().run()],
              [text.deleteRow, () => chain().deleteRow().run()],
              [text.deleteColumn, () => chain().deleteColumn().run()],
              [text.mergeCells, () => chain().mergeOrSplit().run()],
              [text.headerRow, () => chain().toggleHeaderRow().run()],
              [text.deleteTable, () => chain().deleteTable().run()],
            ] as const
          ).map(([label, run]) => (
            <Button key={label} variant="outline" size="sm" onClick={run}>
              {label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

const Divider = () => <span aria-hidden className="mx-1 h-6 w-px bg-border" />;

const WIDTHS = [25, 40, 50, 60, 75, 100];

type ImageToolsProps = {
  editor: Editor;
  width: number | null;
  alt: string;
  onReplace?: () => void;
};

/** Shown while a picture is selected: how wide it is, what it says, and removing it. */
function ImageTools({ editor, width, alt, onReplace }: ImageToolsProps) {
  const text = getMessages().questions.toolbar;
  // Without `focus`, so that typing a description does not jump back into the text.
  const change = (attrs: { width?: number | null; alt?: string }) =>
    editor.commands.updateAttributes("image", attrs);
  return (
    <div className="flex w-full flex-wrap items-center gap-1 pt-1">
      <NativeSelect
        aria-label={text.imageSize}
        className="h-9 w-auto text-sm"
        value={width ?? ""}
        onChange={(event) =>
          change({ width: event.target.value ? Number(event.target.value) : null })
        }
      >
        <option value="">{text.imageSizeOwn}</option>
        {/* A width that came with the text, such as from another copy, stays selectable. */}
        {[...new Set(width ? [...WIDTHS, width] : WIDTHS)]
          .sort((a, b) => a - b)
          .map((value) => (
            <option key={value} value={value}>
              {text.imageWidth(value)}
            </option>
          ))}
      </NativeSelect>
      {onReplace && (
        <Button variant="outline" size="sm" className="min-h-9" onClick={onReplace}>
          {text.replaceImage}
        </Button>
      )}
      <Button
        variant="outline"
        size="sm"
        className="min-h-9"
        onClick={() => editor.chain().focus().deleteSelection().run()}
      >
        {text.deleteImage}
      </Button>
      <Input
        aria-label={text.imageAlt}
        placeholder={text.imageAlt}
        className="h-9 min-w-48 flex-1 text-sm"
        maxLength={300}
        value={alt}
        onChange={(event) => change({ alt: event.target.value })}
        // Enter would save the whole question.
        onKeyDown={(event) => event.key === "Enter" && event.preventDefault()}
      />
    </div>
  );
}

type ToolProps = {
  icon: LucideIcon;
  label: string;
  isActive?: boolean;
  disabled?: boolean;
  onClick: () => void;
};

function Tool({ icon: Icon, label, isActive, disabled, onClick }: ToolProps) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={isActive}
      disabled={disabled}
      // Keeps the text selection while the button is pressed.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className="inline-flex size-9 items-center justify-center rounded-md outline-none disabled:opacity-40 hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:bg-accent aria-pressed:text-accent-foreground"
    >
      <Icon aria-hidden className="size-4" />
    </button>
  );
}
