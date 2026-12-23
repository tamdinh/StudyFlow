import { expect, it } from "vitest";
import { getMessages } from "@/lib/i18n";
import { authErrorMessage } from "./errors";

const { auth, form } = getMessages();
const failure = { code: "unexpected_failure", status: 500 };

it.each([
  [{ code: "invalid_credentials", status: 400 }, auth.errors.invalidCredentials],
  // Both as answered by Supabase Auth 2.199.
  [{ ...failure, message: "Error sending confirmation email" }, auth.errors.emailNotSent],
  [{ ...failure, message: "Database error saving new user" }, auth.errors.serverError],
  [{ code: "reauthentication_needed", status: 400 }, auth.errors.loginAgain],
  // No answer at all.
  [{ status: 0, message: "Failed to fetch" }, form.requestFailed],
])("explains %j", (error, message) => {
  expect(authErrorMessage(error)).toBe(message);
});
