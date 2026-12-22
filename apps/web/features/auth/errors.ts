import { getMessages } from "@/lib/i18n";

/** Explains an error of Supabase Auth, whose own messages are in English. */
export function authErrorMessage(error: { code?: string }): string {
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
    case "weak_password":
      return auth.errors.weakPassword;
    case "same_password":
      return auth.errors.samePassword;
    case "over_email_send_rate_limit":
    case "over_request_rate_limit":
      return auth.errors.tooManyAttempts;
    case "signup_disabled":
    case "email_provider_disabled":
      return auth.errors.signupDisabled;
    default:
      return form.requestFailed;
  }
}
