import { expect, it } from "vitest";
import { pdfFromPhotos } from "./photos-to-pdf";

it("lists every object at the place where it begins", async () => {
  // Bytes above 127, which must not change on the way.
  const photo = { bytes: new Uint8Array([0xff, 0xd8, 0x00, 0xd9]), width: 200, height: 400 };
  const bytes = new Uint8Array(await pdfFromPhotos([photo, photo]).arrayBuffer());
  const text = new TextDecoder("latin1").decode(bytes);

  const entries = [...text.matchAll(/^(\d{10}) 00000 n $/gm)].map((match) => Number(match[1]));
  expect(entries).toHaveLength(8);
  entries.forEach((offset, index) => {
    expect(text.slice(offset).startsWith(`${index + 1} 0 obj\n`)).toBe(true);
  });
  const table = Number(/startxref\n(\d+)/.exec(text)?.[1]);
  expect(text.slice(table).startsWith("xref\n0 9\n")).toBe(true);
  expect(text.match(/MediaBox \[0 0 72\.00 144\.00\]/g)).toHaveLength(2);
  expect(text).toContain("stream\n\u00ff\u00d8\u0000\u00d9\nendstream");
});
