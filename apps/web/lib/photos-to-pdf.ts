/** Points for each pixel. The document worker draws pages with 200 dots per inch, so none get lost. */
const POINTS = 72 / 200;

export type Photo = { bytes: Uint8Array<ArrayBuffer>; width: number; height: number };

/** A PDF file with one JPEG on each page, exactly as it is. */
export function pdfFromPhotos(photos: Photo[]): Blob {
  const parts: BlobPart[] = [];
  const offsets: number[] = [];
  let length = 0;
  const add = (part: string | Uint8Array<ArrayBuffer>) => {
    // All text here is ASCII, so each letter is one byte.
    parts.push(part);
    length += part.length;
  };
  const addObject = (content: string, stream?: Uint8Array<ArrayBuffer>) => {
    offsets.push(length);
    add(`${offsets.length} 0 obj\n${content}\n`);
    if (stream) {
      add("stream\n");
      add(stream);
      add("\nendstream\n");
    }
    add("endobj\n");
  };

  add("%PDF-1.4\n");
  // Objects 1 and 2, then three for each photo: page, drawing and picture.
  const pageOf = (index: number) => 3 + index * 3;
  addObject("<< /Type /Catalog /Pages 2 0 R >>");
  const pages = photos.map((_, index) => `${pageOf(index)} 0 R`).join(" ");
  addObject(`<< /Type /Pages /Count ${photos.length} /Kids [${pages}] >>`);
  photos.forEach(({ bytes, width, height }, index) => {
    const [w, h] = [(width * POINTS).toFixed(2), (height * POINTS).toFixed(2)];
    const page = pageOf(index);
    addObject(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents ${page + 1} 0 R /Resources << /XObject << /P ${page + 2} 0 R >> >> >>`,
    );
    const drawing = new TextEncoder().encode(`${w} 0 0 ${h} 0 0 cm /P Do`);
    addObject(`<< /Length ${drawing.length} >>`, drawing);
    addObject(
      `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>`,
      bytes,
    );
  });
  const table = length;
  const entries = offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`);
  add(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n${entries.join("")}`);
  add(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`);
  return new Blob(parts, { type: "application/pdf" });
}
