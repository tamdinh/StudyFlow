import type { Editor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import { canJoin } from "@tiptap/pm/transform";

/** The picture that is selected, if one is. */
export function selectedImage(editor: Editor) {
  const { selection } = editor.state;
  return selection instanceof NodeSelection && selection.node.type.name === "image"
    ? selection.node.attrs
    : null;
}

/** Changes the paragraphs and headings of the selection, or the selected picture. */
export function setAlign(editor: Editor, align: "left" | "center" | "right") {
  const value = align === "left" ? null : align;
  if (selectedImage(editor)) {
    return editor.chain().focus().updateAttributes("image", { align: value }).run();
  }
  return editor
    .chain()
    .focus()
    .updateAttributes("paragraph", { align: value })
    .updateAttributes("heading", { align: value })
    .run();
}

export function setLanguage(editor: Editor, lang: string | null) {
  return editor
    .chain()
    .focus()
    .updateAttributes("paragraph", { lang })
    .updateAttributes("heading", { lang })
    .run();
}

/**
 * Puts back together what a document broke into lines: the selected paragraphs become one. With only
 * a cursor, the paragraph takes in the one after it.
 */
export function joinLines(editor: Editor) {
  const { state } = editor;
  const { from, to, empty } = state.selection;
  const tr = state.tr;

  // Where one selected paragraph ends and the next begins.
  const borders: number[] = [];
  state.doc.nodesBetween(from, to, (node, pos, parent, index) => {
    if (node.type.name !== "paragraph" || !parent) return;
    const next = index + 1 < parent.childCount ? parent.child(index + 1) : null;
    const end = pos + node.nodeSize;
    if (next?.type.name === "paragraph" && (empty || end < to)) borders.push(end);
  });
  // From the last to the first, so that the earlier places stay where they are.
  for (const border of borders.reverse()) {
    if (!canJoin(tr.doc, border)) continue;
    const before = tr.doc.resolve(border).nodeBefore!;
    const after = tr.doc.resolve(border).nodeAfter!;
    const space = before.content.size > 0 && after.content.size > 0;
    const needsSpace = space && !/\s$/.test(before.textContent) && !/^\s/.test(after.textContent);
    tr.join(border);
    if (needsSpace) tr.insertText(" ", border - 1);
  }

  // A line break inside a paragraph is one too.
  const breaks: number[] = [];
  const start = tr.doc.resolve(tr.mapping.map(from, -1)).start();
  const end = tr.doc.resolve(tr.mapping.map(to)).end();
  tr.doc.nodesBetween(start, end, (node, pos) => {
    if (node.type.name === "hardBreak") breaks.push(pos);
  });
  for (const pos of breaks.reverse()) tr.replaceWith(pos, pos + 1, state.schema.text(" "));

  if (!tr.docChanged) return false;
  editor.view.dispatch(tr.scrollIntoView());
  editor.commands.focus();
  return true;
}
