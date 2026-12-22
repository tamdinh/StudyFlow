import { detectImageType } from "./image-type";

export type DocumentType = "pdf" | "docx" | "png" | "jpeg";

export const mimeTypes: Record<DocumentType, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  png: "image/png",
  jpeg: "image/jpeg",
};

const find = (bytes: Uint8Array, text: string) =>
  Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).indexOf(text, 0, "latin1");

/** Decided by what is in the file. The worker checks it again when it opens the file. */
export function detectDocumentType(bytes: Uint8Array): DocumentType | null {
  const image = detectImageType(bytes);
  if (image) return image === "image/png" ? "png" : image === "image/jpeg" ? "jpeg" : null;
  // Some programs write a few bytes before a PDF's header.
  const pdfHeader = find(bytes.subarray(0, 1024), "%PDF-");
  if (pdfHeader >= 0) return "pdf";
  // A Word file is a ZIP archive with this entry. Its name is stored uncompressed.
  if (find(bytes.subarray(0, 4), "PK\x03\x04") === 0 && find(bytes, "word/document.xml") > 0) {
    return "docx";
  }
  return null;
}
