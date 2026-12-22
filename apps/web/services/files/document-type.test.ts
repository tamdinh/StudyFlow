import { expect, it } from "vitest";
import { detectDocumentType } from "./document-type";

const bytes = (text: string) => Uint8Array.from(text, (character) => character.charCodeAt(0));

it.each([
  ["%PDF-1.7\n", "pdf"],
  ["\xef\xbb\xbf%PDF-1.4\n", "pdf"],
  ["PK\x03\x04....word/document.xml....", "docx"],
  ["PK\x03\x04....xl/workbook.xml....", null],
  ["\x89PNG\r\n\x1a\n...", "png"],
  ["\xff\xd8\xff\xe0", "jpeg"],
  ["RIFF\x00\x00\x00\x00WEBPVP8 ", null],
  // An old .doc file.
  ["\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1", null],
  ["<html>%PDF</html>", null],
  ["", null],
])("recognises documents by content", (content, expected) => {
  expect(detectDocumentType(bytes(content))).toBe(expected);
});
