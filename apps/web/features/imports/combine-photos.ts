import { openPhoto } from "@/lib/open-photo";
import { pdfFromPhotos, type Photo } from "@/lib/photos-to-pdf";

/** Pixels. Letters stay sharp, and thirty pages stay below the size limit. */
const MAX_SIDE = 3000;

/** Draws a photo again: upright, as a JPEG, and without the place where it was taken. */
async function redraw(file: File): Promise<Photo> {
  const source = await openPhoto(file);
  try {
    const scale = Math.min(1, MAX_SIDE / Math.max(source.width, source.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(source.width * scale);
    canvas.height = Math.round(source.height * scale);
    const context = canvas.getContext("2d")!;
    // What is see-through would turn black.
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingQuality = "high";
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.85),
    );
    if (!blob) throw new Error("The browser cannot write a JPEG");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return { bytes, width: canvas.width, height: canvas.height };
  } finally {
    source.close();
  }
}

/** Photos of several pages as one document. Fails if the browser cannot open one of them. */
export async function combinePhotos(files: File[]): Promise<Blob> {
  const photos: Photo[] = [];
  // One after the other: a phone may not have the memory for all of them at once.
  for (const file of files) photos.push(await redraw(file));
  return pdfFromPhotos(photos);
}
