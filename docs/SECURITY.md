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
- **Access to children's data.** Only adults of the family, and the student if they have a login, can
  change a student profile. They, and teachers whose invitation they accepted, can read it. Tests
  cover other parents, teachers, students and visitors.
- **Invitations.** Access to a child starts only when someone accepts a link: a random token, valid for
  seven days, stored as a hash. A family link works once; a teacher's link works for a whole class. A
  link can be revoked, and stops working when its creator leaves the family. Either side can end the
  access later.
- **Account deletion.** Users delete their own account and data after entering their password again.
- **Questions and answer keys.** Only the person who wrote a question can read or change it, in the
  database too. Tests cover other teachers, parents and students, and references to other people's
  subjects, curricula and pictures.
- **Pictures.** The bucket is private. The server decides by a file's content whether it is a PNG, JPEG or
  WebP, and accepts up to 5 MB. The browser redraws a picture before sending it, which drops hidden data such
  as where a photo was taken. Deleting an account deletes its files.
- **Question content.** Stored as structured data, never as HTML. KaTeX draws formulas without `trust`,
  so a formula cannot add links or scripts.
- **Audit log.** Database triggers record changes to accounts, families, students and questions.
- **Login.** Registration is open to anyone. A new password needs 8 characters, and an email address is
  confirmed first when the Supabase project requires it, as it should.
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
- Every new page and Server Action starts with `requireUser()` or `requireAdult()`.
- Never grant access because of a role: anyone can register as a teacher.
- Nothing a client sends is trusted for scores, times, ownership or roles.
- Answer keys never leave the server before results are released, including inside page data.
- Secrets never get a `NEXT_PUBLIC_` name.

## Not in place yet

| Gap                                                        | When                                   |
| ---------------------------------------------------------- | -------------------------------------- |
| A child on a parent's account can leave the student page   | Phase 3, before answer keys            |
| Email service, see DEPLOYMENT.md                           | Before others register                 |
| Pictures uploaded but never used in a question stay stored | When storage use matters               |
| Rate limits on uploads                                     | Before many people use it              |
| Rate limits on exam submission                             | Phase 3                                |
| Upload validation, prompt-injection defences               | Phase 4                                |
| Content-Security-Policy                                    | Before launch; needs the editors first |
| Database backups and a restore test                        | Before real student data               |
