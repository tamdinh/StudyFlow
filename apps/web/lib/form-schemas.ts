import { z } from "zod";
import { getMessages } from "@/lib/i18n";

const { validation } = getMessages();

/** The same limit as the database's check constraints. */
export const displayNameSchema = z
  .string()
  .transform((name) => name.replace(/\s+/g, " ").trim())
  .pipe(z.string().min(1, validation.nameRequired).max(80, validation.nameTooLong));

export const gradeLevels = Array.from({ length: 12 }, (_, index) => index + 1);

export const studentSchema = z.object({
  displayName: displayNameSchema,
  gradeLevel: z.number(validation.grade).int().min(1).max(12).nullable(),
});
export type StudentInput = z.infer<typeof studentSchema>;

export const adultAccountSchema = z.object({ displayName: displayNameSchema });
export type AdultAccountInput = z.infer<typeof adultAccountSchema>;

export const nameSchema = z.object({ name: displayNameSchema });

/** What a Server Action reports back to its form. */
export type ActionResult = { ok: true } | { ok: false; error: string };
