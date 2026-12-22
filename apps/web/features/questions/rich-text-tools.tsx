"use client";

import { newPartId } from "@studyflow/question-schema";
import { NodeSelection } from "@tiptap/pm/state";
import { useEditorState, type Editor } from "@tiptap/react";
import {
  Bold,
  Code,
  Heading,
  ImagePlus,
  Italic,
  List,
  ListOrdered,
  Radical,
  RectangleEllipsis,
  Subscript,
  Superscript,
  Table,
  Underline,
  type LucideIcon,
} from "lucide-react";
import { createContext, useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { getMessages } from "@/lib/i18n";
import { FormulaPanel, type Formula } from "./formula-panel";
import { ImagePanel } from "./image-panel";

type Panel = "formula" | "image";
type Target = { editor: Editor; withBlanks: boolean };

type Tools = {
  /** Makes the toolbar work on this editor. */
  use: (target: Target) => void;
  /** Lets go of an editor that is about to disappear. */
  release: (editor: Editor) => void;
  openFormula: () => void;
  focusToolbar: () => void;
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
    }),
    [use, release],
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
              editor.chain().focus().insertContent({ type: "image", attrs }).run();
            }}
          />
        )}
      </div>
      {children}
    </ToolsContext>
  );
}

type ToolbarProps = Target & { imagesAllowed: boolean; onPanel: (panel: Panel) => void };

function Toolbar({ editor, withBlanks, imagesAllowed, onPanel }: ToolbarProps) {
  const text = getMessages().questions.toolbar;
  const active = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current.isActive("bold"),
      italic: current.isActive("italic"),
      underline: current.isActive("underline"),
      superscript: current.isActive("superscript"),
      subscript: current.isActive("subscript"),
      heading: current.isActive("heading"),
      bulletList: current.isActive("bulletList"),
      orderedList: current.isActive("orderedList"),
      codeBlock: current.isActive("codeBlock"),
      table: current.isActive("table"),
    }),
  });
  const chain = () => editor.chain().focus();
  const toggles: { icon: LucideIcon; label: string; isActive: boolean; run: () => boolean }[] = [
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

  return (
    <div role="group" aria-label={text.label} className="flex flex-wrap gap-0.5 p-1">
      {toggles.map(({ icon, label, isActive, run }) => (
        <Tool key={label} icon={icon} label={label} isActive={isActive} onClick={run} />
      ))}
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
      {withBlanks && (
        <Button variant="outline" size="sm" onClick={insertBlank}>
          <RectangleEllipsis aria-hidden className="size-4" />
          {text.blank}
        </Button>
      )}
      {active.table && (
        <div className="flex w-full flex-wrap gap-1 pt-1">
          {(
            [
              [text.addRow, () => chain().addRowAfter().run()],
              [text.addColumn, () => chain().addColumnAfter().run()],
              [text.deleteRow, () => chain().deleteRow().run()],
              [text.deleteColumn, () => chain().deleteColumn().run()],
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

type ToolProps = { icon: LucideIcon; label: string; isActive?: boolean; onClick: () => void };

function Tool({ icon: Icon, label, isActive, onClick }: ToolProps) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={isActive}
      // Keeps the text selection while the button is pressed.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className="inline-flex size-9 items-center justify-center rounded-md outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:bg-accent aria-pressed:text-accent-foreground"
    >
      <Icon aria-hidden className="size-4" />
    </button>
  );
}
