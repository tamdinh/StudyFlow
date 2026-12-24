import {
  blockSchema,
  inlineSchema,
  markSchema,
  richTextFromImport,
  richTextSchema,
} from "@studyflow/question-schema";
import { getSchema } from "@tiptap/core";
import { expect, it } from "vitest";
import { richTextExtensions } from "./rich-text-extensions";

it("lets the editor write only what the question schema accepts", () => {
  const editor = getSchema(richTextExtensions);
  const namesOf = (schema: { options: readonly { shape: { type: { value: string } } }[] }) =>
    schema.options.map(({ shape }) => shape.type.value);
  const accepted = [
    ...namesOf(blockSchema),
    ...namesOf(inlineSchema),
    ...["doc", "listItem", "tableRow", "tableCell", "tableHeader"],
  ];
  expect(Object.keys(editor.nodes).sort()).toEqual(accepted.sort());
  expect(Object.keys(editor.marks).sort()).toEqual([...markSchema.shape.type.options].sort());
});

it("keeps where an imported table and the text in its cells stand", () => {
  const doc = richTextFromImport("| :---: |\n| 1 | 2 |\n| :---: | :---: |");
  const edited = getSchema(richTextExtensions).nodeFromJSON(doc).toJSON() as unknown;
  expect(richTextSchema.parse(edited)).toMatchObject(doc);
});
