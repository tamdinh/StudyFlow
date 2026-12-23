import { getMessages } from "@/lib/i18n";

/** Explains an error of Supabase Auth, whose own messages are in English. */
export function authErrorMessage(error: {
  code?: string;
  status?: number;
  message?: string;
}): string {
  const { auth, form } = getMessages();
  switch (error.code) {
    case "invalid_credentials":
      return auth.errors.invalidCredentials;
    case "email_not_confirmed":
      return auth.errors.emailNotConfirmed;
    case "email_exists":
    case "user_already_exists":
      return auth.errors.emailExists;
    case "email_address_invalid":
    case "email_address_not_authorized":
      return auth.errors.emailRejected;
    case "user_banned":
      return auth.errors.accountLocked;
    case "weak_password":
      return auth.errors.weakPassword;
    case "same_password":
      return auth.errors.samePassword;
    // "Secure password change": a login older than a day has to be renewed first.
    case "reauthentication_needed":
      return auth.errors.loginAgain;
    case "over_email_send_rate_limit":
    case "over_request_rate_limit":
      return auth.errors.tooManyAttempts;
    case "signup_disabled":
    case "email_provider_disabled":
      return auth.errors.signupDisabled;
    default:
      // Supabase gives every internal failure the same code, so only the message tells them apart.
      if (/^error sending .*email/i.test(error.message ?? "")) return auth.errors.emailNotSent;
      return (error.status ?? 0) >= 500 ? auth.errors.serverError : form.requestFailed;
  }
}
