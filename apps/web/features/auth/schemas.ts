import { z } from "zod";
import { displayNameSchema } from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";

const { validation } = getMessages();

const emailSchema = z.string().trim().pipe(z.email(validation.email));

const newPasswordSchema = z
  .string()
  .min(8, validation.passwordTooShort)
  // Supabase Auth hashes with bcrypt, which reads 72 bytes.
  .refine((password) => new TextEncoder().encode(password).length <= 72, {
    error: validation.passwordTooLong,
  });

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, validation.passwordRequired),
});

export const registerSchema = z.object({
  displayName: displayNameSchema,
  email: emailSchema,
  password: newPasswordSchema,
  accountRole: z.enum(["parent", "teacher", "student"], validation.role),
});

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z.object({ password: newPasswordSchema });
