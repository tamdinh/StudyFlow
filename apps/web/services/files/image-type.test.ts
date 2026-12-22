import { expect, it } from "vitest";
import { detectImageType } from "./image-type";

const bytes = (text: string) => Uint8Array.from(text, (character) => character.charCodeAt(0));

it.each([
  ["\x89PNG\r\n\x1a\n...", "image/png"],
  ["\xff\xd8\xff\xe0", "image/jpeg"],
  ["RIFF\x00\x00\x00\x00WEBPVP8 ", "image/webp"],
  ["RIFF\x00\x00\x00\x00WAVE", null],
  ["<svg onload=alert(1)>", null],
  ["", null],
])("recognises images by content", (content, expected) => {
  expect(detectImageType(bytes(content))).toBe(expected);
});
