/**
 * A photo as something a canvas can draw. An iPhone keeps photos as HEIC, which only Safari opens
 * by itself. The program that reads them for other browsers is large, so it is fetched only then.
 */
export async function openPhoto(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file);
  } catch (error) {
    const { isHeic, heicTo } = await import("heic-to/next");
    if (!(await isHeic(file))) throw error;
    return heicTo({ blob: file, type: "bitmap" });
  }
}

/** Some systems do not name the type of a HEIC file. */
export const isPhoto = (file: File) =>
  file.type.startsWith("image/") || /\.hei[cf]$/i.test(file.name);
