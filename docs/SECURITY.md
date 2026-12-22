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
- **Student mode.** A parent hands their login to a child, by a button or by starting an exam. That login
  then opens only the child's pages, and RLS hides questions, answer keys and exam contents from it, also
  through Supabase's API. Nothing can undo it for that login: getting out means entering the password,
  which makes a new one.
- **Exams.** Only the student can start, answer and submit an attempt: their own login, or a parent's in
  student mode. The server decides times, scores and attempts. Browsers have no right to write attempts,
  answers, results or grades, and no right at all to read an attempt's answer keys.
- **Results.** The student's side sees a result after its release, and the answers only if the exam allows
  it. Only the exam's author grades, and only while they are responsible for the student.
- **Repeated and late requests.** Saving and submitting twice changes nothing. An older tab cannot
  overwrite newer answers. Nothing is accepted more than ten seconds after the deadline. An attempt can be
  saved 120 times a minute.
- **Pictures.** The bucket is private. The server decides by a file's content whether it is a PNG, JPEG or
  WebP, and accepts up to 5 MB. The browser redraws a picture before sending it, which drops hidden data such
  as where a photo was taken. A student sees a picture only as part of an attempt. Deleting an account
  deletes its files.
- **Question content.** Stored as structured data, never as HTML. KaTeX draws formulas without `trust`,
  so a formula cannot add links or scripts.
- **Audit log.** Database triggers record changes to accounts, families, students, questions, exams,
  assignments, attempts and grades, and handing over a login.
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
  needs the owner connection, check authorization in the service first, and test that check. For a
  transaction, use `withOwnerRights`, which also tells the audit log who acts.
- `proxy.ts` only refreshes sessions. It is not an access check: every page, action and handler makes
  its own.
- Every new page and Server Action starts with `requireUser()` or `requireAdult()`, which refuse student
  mode. Pages under `/learn/<student>` start with `requireLearner()`. A handler that uses
  `getCurrentUser()` has to look at `studentMode` itself.
- A table with something that a child must not see needs a restrictive policy with
  `app_private.in_student_mode()`.
- Never grant access because of a role: anyone can register as a teacher.
- Nothing a client sends is trusted for scores, times, ownership or roles.
- Answer keys never leave the server before results are released, including inside page data.
- Secrets never get a `NEXT_PUBLIC_` name.

## Not in place yet

| Gap                                                                                                                     | When                                   |
| ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| In student mode, someone with developer tools can still reach a parent's other data and password through Supabase's API | Before launch                          |
| A password saved in the browser opens the parent's pages                                                                | Tell parents; the browser decides      |
| Email service, see DEPLOYMENT.md                                                                                        | Before others register                 |
| Pictures uploaded but never used in a question stay stored                                                              | When storage use matters               |
| Rate limits on uploads                                                                                                  | Before many people use it              |
| Upload validation, prompt-injection defences                                                                            | Phase 4                                |
| Content-Security-Policy                                                                                                 | Before launch; needs the editors first |
| Database backups and a restore test                                                                                     | Before real student data               |
