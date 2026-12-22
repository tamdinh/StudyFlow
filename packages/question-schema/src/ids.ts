import { z } from "zod";

const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";

/** Names a part of a question, such as an option. Unique within the question. */
export const partIdSchema = z.string().regex(/^[a-z0-9]{1,40}$/);

/**
 * Random, because the parts of matching and ordering questions are stored in the order of their
 * ids. An id that followed the author's order would give the answer away.
 */
export function newPartId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}
