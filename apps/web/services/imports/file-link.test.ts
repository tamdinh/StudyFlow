import { describe, expect, it } from "vitest";
import { fileAddress, fileNameFrom } from "./file-link";

const id = "1AbCdEfGhIjKlMnOpQ";
const drive = `https://drive.usercontent.google.com/download?export=download&confirm=t&id=${id}`;

describe("fileAddress", () => {
  it.each([
    [`https://drive.google.com/file/d/${id}/view?usp=sharing`, drive],
    [`https://drive.google.com/open?id=${id}`, drive],
    [`https://drive.google.com/file/d/${id}/view?resourcekey=0-abc`, `${drive}&resourcekey=0-abc`],
    [
      `https://docs.google.com/document/d/${id}/edit?tab=t.0`,
      `https://docs.google.com/document/d/${id}/export?format=docx`,
    ],
    [
      "https://www.dropbox.com/scl/fi/abc/de.pdf?rlkey=xyz&dl=0",
      "https://www.dropbox.com/scl/fi/abc/de.pdf?rlkey=xyz&dl=1",
    ],
    ["https://example.com/de.pdf?v=2", "https://example.com/de.pdf?v=2"],
    ["https://drive.google.com/drive/my-drive", "https://drive.google.com/drive/my-drive"],
  ])("%s", (link, address) => expect(fileAddress(new URL(link)).href).toBe(address));
});

it("names the file", () => {
  const address = new URL("https://example.com/files/%C4%90%E1%BB%81%201.pdf?x=1");
  const latin1 = (text: string) => Buffer.from(text, "utf8").toString("latin1");
  expect(fileNameFrom(undefined, address)).toBe("Đề 1.pdf");
  expect(fileNameFrom("attachment", address)).toBe("Đề 1.pdf");
  expect(fileNameFrom(`attachment; filename="de.pdf"`, address)).toBe("de.pdf");
  expect(fileNameFrom(`attachment; filename="${latin1("Đề.pdf")}"`, address)).toBe("Đề.pdf");
  expect(
    fileNameFrom("attachment; filename=\"x.pdf\"; filename*=UTF-8''%C4%90%E1%BB%81.pdf", address),
  ).toBe("Đề.pdf");
  expect(fileNameFrom(undefined, new URL("https://example.com/"))).toBe("example.com");
});
