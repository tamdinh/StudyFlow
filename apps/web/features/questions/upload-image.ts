import { z } from "zod";
import { isPhoto, openPhoto } from "@/lib/open-photo";
import { MAX_IMAGE_BYTES } from "@/lib/question-image";

const MAX_SIDE = 1600;
const answerSchema = z.object({ id: z.uuid() });

/**
 * Drawing the picture again makes it small enough to load quickly, and drops what a phone hides in
 * a photo, such as the place where it was taken.
 */
export async function redraw(file: File, maxSide = MAX_SIDE): Promise<Blob> {
  const bitmap = await openPhoto(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  // A photo stays a JPEG. Anything else may be a drawing with thin lines or see-through parts.
  const type = isPhoto(file) && !/png|gif|webp|svg/.test(file.type) ? "image/jpeg" : "image/png";
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9));
  if (!blob || blob.size > MAX_IMAGE_BYTES) throw new Error("The picture is too large");
  return blob;
}

/** Uploads a picture and returns the id that content refers to. */
export async function uploadImage(file: File): Promise<string> {
  const response = await fetch("/api/v1/question-assets", {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body: await redraw(file),
  });
  if (!response.ok) throw new Error(`Upload answered ${response.status}`);
  return answerSchema.parse(await response.json()).id;
}
