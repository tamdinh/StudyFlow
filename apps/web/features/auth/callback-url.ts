export const callbackFlows = {
  confirm: { success: "/dashboard", failure: "/login?notice=confirm-failed" },
  reset: { success: "/reset-password", failure: "/forgot-password?notice=reset-failed" },
} as const;

export type CallbackFlow = keyof typeof callbackFlows;

/**
 * Where the link in an email leads. Supabase follows it only if its redirect allow list has
 * `<origin>/auth/callback/*`; otherwise it uses the Site URL.
 */
export const callbackUrl = (flow: CallbackFlow) =>
  `${window.location.origin}/auth/callback/${flow}`;
