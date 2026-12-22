# Security

The platform will hold information about children. Access is denied unless something explicitly
allows it.

## In place

- **Closed database defaults.** A new table or function is not reachable through the Supabase API
  until a migration grants access. Tested for both API roles.
- **RLS check.** A test fails if any table in the exposed schema has RLS off.
- **Acting as the user.** `withUserContext(db, claims, work)` runs a transaction under the user's role
  and claims, so RLS applies to Drizzle queries too. Tests cover isolation between two users, forged
  ownership, and that nothing leaks to the next user of a pooled connection.
- **Verified identity.** Server code uses `auth.getClaims()`, which verifies the token. Do not use
  `auth.getSession()` for authorization.
- **Key safety.** A build stops if a secret or service-role key is set as the publishable key.
  Environment errors name variables and never print values.
- **Response headers.** No sniffing, no framing, a limited referrer and no device permissions.
- **Dependencies.** pnpm refuses unapproved install scripts and avoids releases less than a day old.

## Rules for new code

- `getDatabase()` connects as the owner and **bypasses RLS**. Prefer `withUserContext`. If an operation
  needs the owner connection, check authorization in the service first, and test that check.
- `proxy.ts` only refreshes sessions. It is not an access check: every page, action and handler makes
  its own.
- Nothing a client sends is trusted for scores, times, ownership or roles.
- Answer keys never leave the server before results are released, including inside page data.
- Secrets never get a `NEXT_PUBLIC_` name.

## Not in place yet

| Gap                                             | When                                   |
| ----------------------------------------------- | -------------------------------------- |
| Login, roles and access policies                | Phase 1                                |
| Audit log, account and data deletion            | Phase 1                                |
| Email confirmation and Auth rate-limit settings | Phase 1, in each hosted project        |
| Rate limits on exam submission                  | Phase 3                                |
| Upload validation, prompt-injection defences    | Phase 4                                |
| Content-Security-Policy                         | Before launch; needs the editors first |
| Database backups and a restore test             | Before real student data               |
