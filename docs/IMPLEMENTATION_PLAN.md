# Implementation plan

The phases come from section 12 of the [specification](IMPLEMENTATION_SPEC.md). Each one is reviewed
before the next starts.

Decided on 2026-12-22: the platform is for parents who help their own children study and revise. The
teacher role, teacher-student links, teachers' invitations and learning groups, all from Phase 1, were
removed. The next priority is importing exams from PDF files and pictures accurately.

| Phase                              | Status      |
| ---------------------------------- | ----------- |
| 0. Foundation                      | Done        |
| 1. Identity and student management | Done        |
| 2. Question bank                   | Done        |
| 3. Exam engine                     | Done        |
| 4. Document import                 | Done        |
| 5. Learning analytics              | Not started |
| 6. Improvements                    | Not started |

## Phase 0

Done: monorepo, Next.js and TypeScript, Supabase clients and local stack, Drizzle and the first
migration, environment validation, shared Zod schemas, shadcn/ui theme and first component, unit,
integration and browser tests, CI, documentation.

## Phase 1

Decided on 2026-12-22: registration is open to anyone, and a student without an email address uses a
parent's account.

Part 1:

- `profiles`, created together with the Auth user, and the audit log.
- Registration with email confirmation, login, logout and password reset.
- Families, and student profiles with or without a login.
- First dashboards for parents and students, and an account page.

Part 2:

- Invitation links: for another parent, and for a student with a login.
- Deleting one's own account and data.

Not built:

- Parts of the platform admin beyond accounts. The page at `/admin` came later, see below.
- Linking a child's existing profile to a login that they get later.

## Phase 2

- Subjects, grades, curricula, topics and subtopics, shared and one's own.
- Ten types of question, with rich text, tables, formulas and pictures.
- Drafts, review status, publishing, immutable versions, archiving and copying.
- Search without accents, filters and tags.
- Import from a spreadsheet, as drafts.

Not built:

- Sharing a question bank with another parent.
- Audio. Listening exercises are in Phase 6.
- Grades beyond 1 to 12, and shared curricula for grades other than 5, which need a migration.
- Reading passages and pictures in the spreadsheet import.

## Phase 3

- Exams from published questions: sections, points, random picking, order, time limits, attempts, pass
  mark, preview, archiving.
- Assignments to students, with a deadline and a limit of their own.
- Taking an exam: a copy of the questions for each attempt, a clock, autosave, recovery after a lost
  connection or a closed page, handing in by hand or when the time is up.
- Automatic grading of every type except short answers and essays, which the exam's author grades. The
  author can correct any score, and leave a comment.
- Results at once, or when the author releases them, with or without the answers.
- Student mode, for a child who uses a parent's account. See [ARCHITECTURE.md](ARCHITECTURE.md).

Not built:

- Rubrics, and grading with the help of AI.
- Practice that a student starts without an assignment.
- A different random selection of questions for each student. Random picking happens while writing the
  exam.
- One page with the assignments of all exams. Each exam shows its own.
- Sharing an exam with another parent.
- Listening exercises, which are in Phase 6.

## Phase 4

Decided on 2026-12-22: Tesseract reads scanned pages, not PaddleOCR. See
[ARCHITECTURE.md](ARCHITECTURE.md).

- Import of PDF, DOCX, JPG and PNG files, which wait in a queue for a Python worker.
- Text, tables, pictures, fractions and Word formulas from the file; text recognition for scanned pages.
- Photos: the sheet is cut out, turned upright, straightened and evenly lit before it is read. Several photos
  chosen together become one document. Pages with two columns, drawings in scans, and options that are drawings.
- Finding questions, options, answers, points and explanations with AI (OpenAI, Anthropic, Gemini,
  OpenRouter or a compatible service), or with rules when none is set up. The administrator sets the
  provider, key and model on the admin page, and can test the key.
- Checks against the document: answers that it does not state are dropped, and doubts are shown.
- Review beside the original: a frame around the source of each question, editing, another type, approving
  and rejecting. One button approves all questions that are complete and have no warning, after asking. Only
  approving puts a question into the question bank.
- Import from a link to such a file, also a share link of Google Drive, Google Docs or Dropbox.
- On a phone, a camera that says when all four corners of the page are in view. The worker still cuts the
  sheet out of the full photo. An iPhone's HEIC photos are converted in the browser, but not from a link.
- A second file with the answers. Its pages follow those of the exam, and no questions are taken from them.
- An answer sheet for each import: all questions with their answers, filled in by hand, from a pasted
  list, or from a file of answers added afterwards. It also corrects answers of questions in the bank.
- Suggested answers: the model solves the questions that have none, when asked, and shows each answer with
  its reasons on the sheet. The owner takes them over one at a time.
- Cutting the picture of a question out of the page by hand, and taking it away, while reviewing.
- Correcting later: a question from a document shows its place in the original beside its page and editor,
  and the review of the import stays the place to compare a whole exam and publish corrections.
- A draft exam of the document, if wanted, with the title, subject, grade, time and instructions that it
  prints. Approved questions join it in order.

The AI providers are tested with imitations only. Downloads were tested with a server on the same machine; the real
Google Drive and Dropbox still have to be tried. How well the real model reads real exams has to be tried
with a key.

Not built:

- Links of OneDrive and SharePoint, which need an account's permission to download, and Google Drive folders.
- Parts of an exam, such as "Phần I". All questions of a document go into one part, and a file with several
  exams makes one draft.
- Old Word files (.doc). Save them as DOCX.
- Pictures of the pages of a Word file. Its text is shown instead.
- Without AI: reading passages as one question with parts, and in photos all formulas except simple
  fractions. "÷" is often read as "+" there. In PDF files, fractions, roots and lines above letters work.
- Formulas made with MathType in Word files.

## The "Góc Làm Bài" design

The screens follow the design the product owner made: its colours and type, the list of exams with what
each one waits for, the results of the children, one question at a time when an imported document is
checked, a mark out of 10 and the parent's words on a marked paper.

The design also shows marks in the list of exams. They were moved out on 2026-12-24: an exam can be done by
several children, and more than once, so the list says only how far the exam itself is, and the marks are
under the results of the children, per child and per time.

Those results are what "Gia đình" opens on (2026-12-24), with the work that waits for a mark first; the
children, parents and invitations are in the tab beside them, so that the menu has one entry for both.

In the design but not built, because each needs data or behaviour that the application does not have:

- Children who sign in with a user name that a parent chose.
- A third choice "I will type the answers" at upload. It would do nothing that reviewing does not.
- Adding a question by hand while checking a document.

## Administrator's page

Built from the design, with the changes the product owner agreed to on 2026-12-23. `/admin` lists the accounts
that log in, locks, unlocks and deletes them, and switches registration off and on. See
[ARCHITECTURE.md](ARCHITECTURE.md).

Changed from the design:

- No approval of new accounts: registration stays open.
- Roles are shown, not changed. Who is an administrator is set on the server (`ADMIN_EMAILS`).
- Deleting asks for the account's email and cannot be undone.
- Children without a login are counted under their parent, not listed.
