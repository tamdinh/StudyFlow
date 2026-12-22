const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export const isInviteToken = (value: string) => TOKEN.test(value);
export const invitePath = (token: string) => `/invite/${token}`;

/**
 * Where to go after logging in. Only an invitation is accepted, so a crafted login link cannot send
 * anyone elsewhere.
 */
export function pathAfterLogin(next: unknown): string {
  const token = typeof next === "string" ? next.replace(/^\/invite\//, "") : "";
  return isInviteToken(token) && next === invitePath(token) ? invitePath(token) : "/dashboard";
}
