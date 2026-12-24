import { z } from "zod";
import { getMessages } from "@/lib/i18n";

const { admin } = getMessages();
const text = admin.ai;

/** The same names as in the document worker's `settings.py`. */
export const aiProviderIds = ["openai", "anthropic", "gemini", "openrouter", "compatible"] as const;
export type AiProviderId = (typeof aiProviderIds)[number];

/** A provider's id, "none" for simple rules, or null while nothing has been chosen here. */
export type AiChoice = AiProviderId | "none" | null;

/** What a form suggests. A provider without one has no model that fits everyone. */
export const suggestedModels: Partial<Record<AiProviderId, string>> = {
  openai: "gpt-6.1-terra",
  anthropic: "claude-opus-5-6",
  gemini: "gemini-4-hydrogen",
};

/** What one provider's form sends. An empty key keeps the stored one. */
export const aiProviderSchema = z
  .object({
    provider: z.enum(aiProviderIds),
    model: z.string().trim().min(1, text.modelRequired).max(200, text.modelTooLong),
    // Goes into an HTTP header, so printable ASCII only.
    apiKey: z
      .string()
      .trim()
      .max(500, text.badKeyText)
      .regex(/^[\x21-\x7e]*$/, text.badKeyText),
    baseUrl: z.string().trim().max(500, text.badAddress),
    /** Only OpenRouter's form has it. Left out means allowed. */
    allowTraining: z.boolean().optional(),
  })
  .superRefine(({ provider, baseUrl }, context) => {
    if (provider !== "compatible") return;
    if (!z.url({ protocol: /^https?$/ }).safeParse(baseUrl).success) {
      context.addIssue({ code: "custom", path: ["baseUrl"], message: text.badAddress });
    }
  });
export type AiProviderInput = z.infer<typeof aiProviderSchema>;
