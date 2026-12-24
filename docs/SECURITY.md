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
  read or change a student profile. Links that teachers had before the platform was for families only give
  no access. Tests cover other parents, such teachers, students and visitors.
- **Invitations.** Access to a child starts only when someone accepts a link: a random token, valid for
  seven days, stored as a hash. A link works once. It
  can be revoked, and stops working when its creator leaves the family. Either side can end the
  access later.
- **Account deletion.** Users delete their own account and data after entering their password again.
- **Administrator.** Named by `ADMIN_EMAILS` on the server, and only once that address is confirmed. To
  everyone else the admin page does not exist. It cannot lock or delete an administrator. A locked account
  cannot log in, and every table refuses the token it already has. Deleting asks for the account's email.
  Locking, unlocking, deleting and switching registration are written to the audit log.
- **AI keys.** A key entered on the admin page is stored encrypted in Supabase Vault and is never sent to a
  browser again. Only the server and the worker read it. A stored key is not sent to a new address: changing
  the address of a compatible service asks for the key again. That address is not restricted, so the
  administrator can name a server inside the network. Changes are written to the audit log, without the key.
- **Backups.** Encrypted with the administrator's password (OpenPGP, AES-256) before they leave the server.
  The password, the storage key and Google's client secret and token are in Supabase Vault and are never
  sent to a browser again. In Google Drive the app can reach only the files that it made (`drive.file`).
  Whoever has the app's server or admin account can also delete the backups, which versioning or object
  lock at an S3 provider guards against. An administrator can send a copy of all data to a destination of
  their own, so that account needs a strong password. Deleted accounts stay in old backups until those are
  removed (`docs/BACKUPS.md`).
- **Questions and answer keys.** Only the person who wrote a question can read or change it, in the
  database too. Tests cover other parents and students, and references to other people's
  subjects, curricula and pictures.
- **Student mode.** A parent hands their login to a child, by a button or by starting an exam. That login
  then opens only the child's pages, and RLS hides questions, answer keys and exam contents from it, also
  through Supabase's API, and lets that login change nothing about the family or the account. Nothing can
  undo it for that login: getting out means entering the password, which makes a new one.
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
- **Imported documents.** Only their owner sees them. The server decides by a file's content whether it is
  a PDF, DOCX, PNG or JPEG, and accepts up to 20 MB, 30 pages and 20 documents a day for each person. The
  worker opens files in a separate process that has no passwords or keys, and limited memory and time.
  A file of answers added later is under the same rules, up to 20 a day. What is read in it are
  suggestions: the worker has no way to make one an answer, and the owner saves them.
- **Suggested answers.** Only the owner can ask, up to 20 times a day, and only the server writes the
  request, so nobody can use the AI key for text of their own. The questions and the pictures of their pages
  go to the AI provider, as at import. The reply goes into `import_answer_suggestions` and nowhere else: no
  answer key changes until the owner takes a suggestion over and saves it. A child does not see them, neither
  in student mode nor with a login of their own.
- **Links to documents.** Registration is open, and our server fetches what people type. It connects only to
  public addresses, by HTTP or HTTPS on their usual ports, so it cannot be used to reach its own network, other
  containers or a cloud's metadata. The check is part of the connection, also for each of up to five
  redirects, so a name cannot change its address in between. A download ends after 45 seconds or 20 MB. Each
  person can run one at a time and ten in ten minutes. Everything that fails gets the same answer, so it says
  nothing about what our server can reach.
- **Text in a document that addresses the AI.** The model has no tools and no access to anything: all it can do
  is return questions, in a fixed structure. An answer that the document does not state is dropped, and a
  person has to approve each question. Pictures are accepted only if they come from that document.
- **The AI provider.** Used only if the administrator or the server's owner sets one up. Then the text and page pictures of
  imported documents go to that company. The upload page says so. Names, email addresses and file names of our
  users are not sent. What a company may do with them depends on its terms: OpenAI is asked not to store them.
  For OpenRouter, a company behind the model may keep them and train with them, unless the administrator
  unticks that on the admin page or the account's privacy settings shut such companies out. It is allowed at
  first, as the product owner asked on 2026-12-24. For the others the terms of the owner's account apply ([DEPLOYMENT.md](DEPLOYMENT.md#6-ai-optional)). The process that opens files never
  has the key.
- **Question content.** Stored as structured data, never as HTML. KaTeX draws formulas without `trust`,
  so a formula cannot add links or scripts.
- **Audit log.** Database triggers record changes to accounts, families, students, questions, exams,
  assignments, attempts, grades and imports, and handing over a login.
- **Login.** Registration is open to anyone, unless the administrator switches it off. A new password needs 8 characters, and an email address is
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
  `app_private.in_student_mode()`. So does every table that a signed-in user can write: see
  `packages/database/schema/student-mode-policies.ts`. A test fails without it.
- Every table needs a restrictive policy with `app_private.is_locked()`. A test fails without it.
- Never grant access because of a role: anyone can register as a parent.
- Nothing a client sends is trusted for scores, times, ownership or roles.
- Answer keys never leave the server before results are released, including inside page data.
- Secrets never get a `NEXT_PUBLIC_` name.

## Not in place yet

| Gap                                                                                                                      | When                                      |
| ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------- |
| In student mode the login is still the parent's: with developer tools a child can read family data and use Supabase Auth | Before launch: a login of the child's own |
| A password saved in the browser opens the parent's pages                                                                 | Tell parents; the browser decides         |
| Email service, see DEPLOYMENT.md                                                                                         | Before others register                    |
| Pictures uploaded but never used in a question stay stored                                                               | When storage use matters                  |
| Rate limits on uploading pictures                                                                                        | Before many people use it                 |
| A limit on the cost of AI for all users together. Registration is open, and each account may import 20 documents a day   | Set a budget at the provider with the key |
| A virus scan of imported documents. Only their owner can download them                                                   | When documents are shared                 |
| A restore into a hosted project, and alerts when a backup fails                                                          | Before real student data                  |
| The administrator's password asked again before the place or password of backups changes                                 | Before real student data                  |
| Content-Security-Policy                                                                                                  | Before launch; needs the editors first    |
