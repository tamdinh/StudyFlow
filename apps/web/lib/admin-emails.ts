/** The addresses in ADMIN_EMAILS, which a comma or a space separates. */
export const parseAdminEmails = (value: string | undefined): string[] =>
  (value ?? "")
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map((email) => email.toLowerCase());
