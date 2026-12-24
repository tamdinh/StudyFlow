import type { Messages } from "@/lib/i18n";
import { MAX_PAGES } from "@/lib/import-schemas";
import { isPhoto } from "@/lib/open-photo";
import { combinePhotos } from "./combine-photos";

/** By name, IMG_9 before IMG_10: cameras count. */
export const inOrder = (a: File, b: File) => a.name.localeCompare(b.name, "vi", { numeric: true });

/** The chosen files as the one file that is uploaded, or what is wrong with them. */
export async function asOneDocument(
  chosen: File[],
  text: Messages["imports"],
): Promise<{ document: Blob; fileName: string } | string> {
  const first = chosen[0]!;
  if (chosen.length > 1 && !chosen.every(isPhoto)) return text.onlyPhotosTogether;
  if (chosen.length > MAX_PAGES) return text.failures.tooManyPages;
  if (chosen.length === 1 && (!isPhoto(first) || /^image\/(jpeg|png)$/.test(first.type))) {
    return { document: first, fileName: first.name };
  }
  try {
    const fileName = `${first.name.replace(/\.[^.]*$/, "")}.pdf`;
    return { document: await combinePhotos(chosen), fileName };
  } catch {
    return text.uploadErrors.type;
  }
}
