import "server-only";

/*
 * The administrator's consent to let the worker write backups into their Google Drive. The scope is
 * `drive.file`: the app sees only the files that it made itself.
 */

const CONSENT_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const ABOUT_URL = "https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)";
const SCOPE = "https://www.googleapis.com/auth/drive.file";

export type GoogleClient = { clientId: string; clientSecret: string };

export function consentUrl(clientId: string, redirectUri: string, state: string): string {
  const parameters = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: SCOPE,
    state,
    // A token that works while nobody is there, given anew even if consent was given before.
    access_type: "offline",
    prompt: "consent",
  });
  return `${CONSENT_URL}?${parameters.toString()}`;
}

const send = (request: typeof fetch, url: string, init?: RequestInit) =>
  request(url, { ...init, redirect: "error", signal: AbortSignal.timeout(20_000) });

async function askForToken(
  request: typeof fetch,
  { clientId, clientSecret }: GoogleClient,
  grant: Record<string, string>,
): Promise<{ access_token?: string; refresh_token?: string } | null> {
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    ...grant,
  });
  const response = await send(request, TOKEN_URL, { method: "POST", body });
  if (!response.ok) return null;
  return (await response.json()) as { access_token?: string; refresh_token?: string };
}

/** The address of the account that the token reads, or null if Drive does not let it. */
async function accountEmail(request: typeof fetch, accessToken: string): Promise<string | null> {
  const response = await send(request, ABOUT_URL, {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) return null;
  const { user } = (await response.json()) as { user?: { emailAddress?: string } };
  return user?.emailAddress ?? null;
}

/** Exchanges the code of the consent. Null when Google refuses, or gives no lasting access. */
export async function connectAccount(
  client: GoogleClient,
  code: string,
  redirectUri: string,
  request: typeof fetch = fetch,
): Promise<{ refreshToken: string; email: string } | null> {
  try {
    const tokens = await askForToken(request, client, {
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
    });
    if (!tokens?.access_token || !tokens.refresh_token) return null;
    // Also shows that the Drive API is switched on in the client's project.
    const email = await accountEmail(request, tokens.access_token);
    return email === null ? null : { refreshToken: tokens.refresh_token, email };
  } catch {
    return null;
  }
}

/** Whether the stored access still works. */
export async function checkAccount(
  client: GoogleClient,
  refreshToken: string,
  request: typeof fetch = fetch,
): Promise<"ok" | "reconnect" | "no_answer"> {
  try {
    const tokens = await askForToken(request, client, {
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    });
    if (!tokens?.access_token) return "reconnect";
    return (await accountEmail(request, tokens.access_token)) === null ? "no_answer" : "ok";
  } catch {
    return "no_answer";
  }
}

/** Takes the access back at Google too. A failure leaves only a token that nobody has any more. */
export async function revokeAccess(
  refreshToken: string,
  request: typeof fetch = fetch,
): Promise<void> {
  try {
    await send(request, REVOKE_URL, {
      method: "POST",
      body: new URLSearchParams({ token: refreshToken }),
    });
  } catch {
    console.warn("Google did not answer when an access was revoked");
  }
}
