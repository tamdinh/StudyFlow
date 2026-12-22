import { vi } from "./vi";

/** Every locale has to provide the same keys as Vietnamese, the initial interface language. */
export type Messages = typeof vi;

const messages = { vi } satisfies Record<string, Messages>;

export type Locale = keyof typeof messages;
export const defaultLocale: Locale = "vi";

export function getMessages(locale: Locale = defaultLocale): Messages {
  return messages[locale];
}
