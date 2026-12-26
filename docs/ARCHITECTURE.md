# Architecture

A modular monolith: one Next.js application, with PostgreSQL and Auth from Supabase, and one Python
worker that reads imported documents. This describes
what exists now. [IMPLEMENTATION_SPEC.md](IMPLEMENTATION_SPEC.md) describes where it is going.

## Layout

| Path                                          | Holds                                                                                 |
| --------------------------------------------- | ------------------------------------------------------------------------------------- |
| `apps/web/app`                                | Routes: pages, layouts and `/api/v1` handlers. Thin; no business logic                |
| `apps/web/features/<module>`                  | Forms and Server Actions of a module, and what only they need                         |
| `apps/web/components`                         | Presentational React. `components/ui` holds shadcn/ui components                      |
| `apps/web/services/<module>`                  | Business logic, one folder per module of the specification                            |
| `apps/web/lib`                                | Wiring: environment, database, Supabase clients, translations                         |
| `apps/web/proxy.ts`                           | Runs before a request and refreshes the Supabase session                              |
| `apps/document-worker`                        | Reads imported documents. Python. See its [README](../apps/document-worker/README.md) |
| `packages/database`                           | Drizzle schema, migrations, connection, `withUserContext`                             |
| `packages/question-schema`                    | What a question can be. See [QUESTION_SCHEMA.md](QUESTION_SCHEMA.md)                  |
| `packages/exam-engine`                        | Rules of an exam: what is missing, deadlines, order, attempts                         |
| `packages/scoring-engine`                     | Grades an answer against its key                                                      |
| `packages/validation`                         | Zod schemas shared by more than one package, and environment parsing                  |
| `supabase/config.jsonc`                       | The local development stack only                                                      |
| `infrastructure/docker`, `docker-compose.yml` | Production images. See [DEPLOYMENT.md](DEPLOYMENT.md)                                 |

The specification's remaining folders are created when something needs them:
`ui`, `api-contracts` and `infrastructure/dokploy`. It asks for no empty packages.

## Dependencies between layers

```text
app, features  ->  services  ->  @studyflow/database
      |                                |
      v                                v
 components                    @studyflow/validation
```

- Route handlers parse input with Zod, call a service and shape the response.
- Services do not import React or Next.js request objects, so they can be tested directly.
- Server Actions do the same for forms: check the user, parse, call a service.
- Components never import services or the database. ESLint enforces this.
- Modules marked `server-only` break the build if they reach a Client Component.

## Document import

```text
upload or link -> file storage + a row in document_imports (queued)
worker -> takes the row -> reads the file -> finds questions -> checks them -> extracted_questions
person -> compares each with the document -> edits, rejects or approves -> question bank, draft exam
```

- Answers that a document does not have are added on the import's answer sheet (`/imports/:id/answers`),
  by hand, by pasting a list, from a file that is added then, or from a language model's suggestions.
  See [Answer sheet](#answer-sheet).
- An approved question keeps its link to the place in the document (`extracted_questions.question_id`, page
  and frame). The question's page and editor show that page beside it, and the import's review shows the
  question as the bank has it now, to correct it later. Deleting the import ends this.
- The database is the queue. The worker asks for a waiting row every three seconds, and `skip locked` lets
  several workers share the work. A document gets three attempts, and its owner can ask again three times.
- The worker cannot publish. It writes `extracted_questions`; only approving, in
  `services/imports`, makes a question of one, for its owner, and only if nothing is missing.
- With AI set up, a language model gets the text and pictures of the pages, and returns questions in a
  fixed structure. Without it, rules look for "Câu 1", "A.", "B." and a list of answers.
- The administrator chooses the provider and model on the admin page (`ai_providers`, with the key in
  Supabase Vault). The worker reads that choice for each document. While nothing has been chosen, it follows
  its environment variables.
- When the model fails, for whatever reason, the rules read the document instead, and the import says that no
  AI was used. The failure goes into `ai_errors` with the provider's status and words, never with anything of
  the document, and the admin page lists it. If the rules cannot read the document either, the import fails or
  is tried again as the model's failure says.
- `providers.py` has one class for OpenAI, one for Anthropic, and one for every service with OpenAI's Chat
  Completions API, which covers Gemini and OpenRouter. All take the same pages and the same structure, so the
  checks below do not depend on the provider. The specification names OpenAI; on 2026-12-23 the product owner
  asked for the others.
- An answer counts only if the document states it. The model has to quote the line, and the worker looks
  that line up. If it is not there, the answer is dropped and the reviewer is told.
- The confidence that a reviewer sees is how much of a question's text was found again in the document. It
  is not the model's own opinion.
- The worker and the web application agree on `extracted.example.json` and `extracted-exam.example.json`,
  which both sides test.
- A link is fetched by the web application, not the worker, so that a wrong link is reported at once. From
  there on it is like an upload. `services/imports/file-link.ts` knows the share links of Google Drive, Google
  Docs and Dropbox. What our server may connect to is in [SECURITY.md](SECURITY.md).
- If the owner asks for it, the worker makes a draft exam with what the document prints about itself: title,
  subject, grade, time and instructions. What it does not print stays empty, or is what the owner chose for the
  questions; the exam's page lists it. The exam has no questions at first. `approveFoundQuestion` adds each one
  in the order of the document, as long as the exam is a draft.

### Reading one question again

A question that was read wrongly, or missed, can be read on its own (`services/imports/rereads.ts`). The
owner draws a frame around it on its page, or takes a photo of it. That is a row in
`import_question_rereads`, a queue of the worker that it takes before documents.

- A PDF with letters of its own is read again from the original, only inside the frame. A scanned page or a
  photo is read from the stored picture of the page, which is straight already, with all else blanked out. A
  new photo is read as an image that is uploaded. A Word file has no pictures of its pages, so only a photo.
- The worker writes what it read into that row and nowhere else. The owner sees it, and only taking it over
  changes the question, or adds one in its place among the numbers.
- What the new reading lacks and the question had, answers, explanation and pictures, is kept
  (`carryOver` in `packages/question-schema`), and so are the subject and the like that the owner chose.
- Only a question that waits for review can be read again. An approved one is corrected in the question bank.

### Answer sheet

`services/imports/answers.ts` lists every question of an import with its answer, those that wait and
those in the question bank. Only saving there changes an answer, and only a person saves:

- For a question that waits, the answer goes into `extracted_questions.edited`. It still has to be approved.
- For one in the bank, a new version is published. Attempts that have started keep their own copy. A
  question with unpublished changes is left to the editor.
- A number for a short answer makes it a numeric question, which grades itself, and anything else for a
  numeric one makes it a short answer. This is the only change of type the database allows.

A file of answers is a row in `import_answer_files`, a second queue of the worker. It reads the file, with
the model or by rules, and writes there what the file states for each number. It writes nowhere else. The
page matches those by number, fills the lines that are empty, and marks them; where a line has another
answer already, it shows both. A list that someone pastes is read in the browser (`lib/answer-text.ts`).

A language model can suggest the answers that are missing, when the owner asks
(`services/imports/suggestions.ts`):

- The web application writes the questions out as it has them then, with their corrections, into a row of
  `import_answer_suggestions`, a third queue of the worker. The worker adds the pictures of their pages, asks
  the model in groups of 15, and writes what it suggests into that row. It writes nowhere else.
- A suggestion is never filled in by itself. The sheet shows it with the model's reasons beside its
  question, the owner takes it over one at a time, and saves as if it had been typed. The reasons become the
  explanation of a question that has none.
- A suggestion is shown only while its question is worded as it was asked.
- The administrator can give this work to another provider or model than the one that reads documents: a
  default one (`app_settings.solver_provider` and `solver_model`), and one for each shared subject
  (`ai_subject_models`), each with the key of its provider. Without a default the reading model does it.
  Turning AI off forgets them all.
- A request has one subject, `import_answer_suggestions.subject_id`, which picks the model. The sheet
  proposes that of most of the questions and lets the owner change it, because an upload says "Toán" until
  the document or its owner says otherwise. A subject that someone added themselves counts as the shared one
  with the same name, or else gets the default model.
- There are no rules to fall back on. Without a model the request fails and says so. Matching, ordering and
  essay questions are not asked about.

One button approves several questions at once. It leaves out those with a warning, or whose text was read with
low confidence (`isUnsure` in `lib/import-schemas.ts`): those are approved one by one.

## Decisions

**Two ways to the database.** Ordinary, permission-safe reads and writes can use the Supabase client,
under RLS. Sensitive operations (starting and submitting exams, grading, publishing, assigning) run
in a service through Drizzle, where they can use transactions. See [SECURITY.md](SECURITY.md).

**Auth calls go from the browser to Supabase.** Its rate limits count attempts per IP address. Sent
through our server, everyone would share one address, and one attacker could lock everybody out.

**A role is not a permission.** People choose parent or student when they register, which
anyone can do. The role decides which pages they see. Access to data comes only from relationships,
such as belonging to a family. The platform admin is separate from these roles.

**The administrator is named by the server.** `ADMIN_EMAILS` lists login emails; only a confirmed one
counts. It is not a column or a role, so nothing in the application can grant it. The administrator manages
accounts at `/admin` and does not see what is in them. Locking is Supabase Auth's ban
(`auth.users.banned_until`), which stops logging in and renewing a token; a token from before still passes
for up to an hour, so a restrictive policy on every table hides everything from a banned login. Closing
registration is a trigger on `auth.users`, because browsers register with Supabase directly. It also refuses
accounts created in the Supabase dashboard.

**Only families, no teachers.** Decided on 2026-12-22, to keep the MVP small. An account that registered as
a teacher before that works like a parent's; its stored role is left as it is. Teachers' data stays in the
database without giving access, see [DATABASE.md](DATABASE.md).

**A child without an email address uses a parent's account.** The parent opens the child's page,
`/learn/<student>`, from their own login. The same page serves a student who has a login. While a
child uses it, the browser is still signed in as the parent.

**Student mode closes the parent's pages to that child.** The parent presses "Giao máy cho con", or the
child starts an exam. A row in `student_sessions` then ties that login, by the `session_id` in its token,
to the child. Pages and actions check it, and so do the policies of the tables with answers. The parent
enters their password to get a new login. Other browsers of the parent are not affected. A separate
login for each child would be stronger, but needs an email address or a PIN of our own. If that comes,
`services/student-mode` and `requireLearner` are the places to change.

**Drizzle owns the schema.** Migrations live in `packages/database/migrations` and nowhere else. The
Supabase CLI has its own migration system, which is switched off, because two histories would
conflict.

**Packages are consumed as TypeScript source.** There is no build step for them: Next.js, Vitest and
Node.js 22.18+ all run the source. Imports within packages therefore end in `.ts`, and syntax that
cannot be erased, such as `enum`, is a type error.

**No Turborepo.** Two packages and one application do not need a task runner. pnpm is enough.

**One `.env` at the root.** Node.js loads it for every script. Variables that are already set win, so
hosted environments need no file.

**A question bank belongs to one person.** Not to a family, because nothing asks for sharing
yet. The policies on `questions` are the only place that would change.

**Published versions never change.** Editing a published question starts a new draft beside it. An exam
names the question, and always uses its published version.

**An attempt is a copy.** Starting one copies the questions, their order, the points and the settings that
matter for the result. Nothing that is edited later reaches it, and a trigger refuses changes. Changing a
published exam therefore only affects attempts that start afterwards.

**Exam rules and grading are pure functions.** `exam-engine` and `scoring-engine` know nothing about the
database or the browser, so another implementation could replace them.

**The server's clock counts.** The deadline is the earliest of the time limit, the exam's end and the
assignment's due date. The page corrects its clock with every save, and hands in by itself. If it is gone,
the next one who reads the attempt closes it, with what was saved: there is no background job.

**Answers carry a sequence number.** The page saves changed answers after a short pause, one request at a
time, and keeps unsent ones in the browser. The server takes an answer only if its number is higher than
the stored one, so repeated requests are harmless, and an older tab learns that it is behind.

**Wrong choices cost points.** With partial scoring, a question with several right answers gives the share
of right ones chosen, minus the share of wrong ones, never below zero.

**Times are Vietnam's.** Deadlines are typed and shown in that zone, whatever the server's or the
browser's is. `lib/dates.ts` is the place to change.

**The question form does not use React Hook Form.** Its value is one nested document whose shape depends
on the question's type, and most fields are Tiptap editors. The same Zod schema checks it on both sides.

**Pictures go through our server.** It checks what the file really is before storing it. Reading one
redirects to a link that lasts five minutes. `aws4fetch` signs the requests; the AWS SDK would be far
larger. Locally, Supabase Storage stands in for R2 with the same protocol.

**Tesseract instead of PaddleOCR.** The specification names PaddleOCR. On 2026-12-22 the product owner
chose Tesseract: it needs far less memory, so it fits on the same small server. With AI, the model
also sees the picture of a scanned page, and can correct what Tesseract misread. `reading/ocr.py` is the
only place to change.

**pdfplumber and PDFium instead of PyMuPDF.** The specification allows an equivalent. PyMuPDF's licence,
AGPL, would ask us to publish our source code or to buy a licence.

**One table for a review.** The specification's `document_import_reviews` is part of `extracted_questions`:
its status, the owner's version and the time. The audit log has who and when.

**Interface text is in `lib/i18n`.** Vietnamese defines the keys. Adding a locale without all of them
is a type error. Choosing a locale per user is not built.

**Versions held back.** Checked on 2026-12-22:

- TypeScript 6.0: `typescript-eslint` does not support 7 yet.
- ESLint 9: plugins of `eslint-config-next` do not support 10 yet. ESLint 9 is marked deprecated.
- Drizzle ORM 0.45: version 1.0 is a release candidate.

## Waiting for the server

Most pages and actions wait for the database, so every press has to show at once that it was taken.

- Link to pages with `@/components/link`, not `next/link`: it shows "Đang tải…" while the page is on its way.
  Show `PageLoading` around a `router.push` inside a transition.
- A button that starts something on the server gets `pending`, which shows a spinner and blocks a second
  press. Buttons that share a transition use `usePendingAction`, so only the pressed one spins.
- A form with an `action` uses `FormButton`.
- There is no `loading.tsx`. It streams the page, which turns a server redirect or 404 into a 200, and lets
  a file be chosen before the form is ready to hear of it.

## API conventions

- Endpoints are under `/api/v1`. Request and response bodies have a Zod schema.
- `GET /api/v1/health` returns 200, or 503 when the database does not answer within three seconds.
  It never says why; the reason is in the server log.

- `POST /api/v1/question-assets` takes one picture as `application/octet-stream`, up to 5 MB, and answers
  with its id. `GET /api/v1/question-assets/:id` redirects to it, or answers 404.
- `POST /api/v1/document-imports` takes one document as `application/octet-stream`, up to 20 MB, with its
  name and details as URI-encoded JSON in the header `x-import-request`. It answers with the import's id.
  `POST /api/v1/document-imports/from-link` takes JSON with a `url` instead of the file.
  `GET /api/v1/document-imports/:id/file` and `.../pages/:number` redirect to the original and to a
  picture of a page, or answer 404. Reviewing goes through Server Actions.
- `POST /api/v1/document-imports/:id/answers` takes a file of answers the same way, with its name in
  `x-file-name`; `GET` on it redirects to the newest one.
- `POST /api/v1/exam-attempts/:id/answers` saves answers and returns `saved`, `conflict` or `closed`, with
  the server's time. `POST /api/v1/exam-attempts/:id/submit` takes the last answers and returns `submitted`
  or `conflict`. Both take JSON only. Refusals are 401, 404, 413, 415, 422 and 429.
- The specification's `/api/v1/questions` and `/api/v1/exams` endpoints are Server Actions for now: only our own pages use
  them.

## Tests

| Kind        | Files                        | Runs against                                                         |
| ----------- | ---------------------------- | -------------------------------------------------------------------- |
| Unit        | `*.test.ts`                  | Nothing external                                                     |
| Integration | `*.integration.test.ts`      | Local Supabase. Refuses a database that is not on this machine       |
| Worker      | `apps/document-worker/tests` | Real files and Tesseract, imitations of AI providers, local Supabase |
| End-to-end  | `apps/web/e2e`               | The production build and local Supabase, desktop and mobile          |

Integration tests fail, rather than skip, when the database is not running. GitHub Actions runs all
of them on every pull request. It does not build the Docker images; Dokploy does, after a merge.
