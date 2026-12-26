# Database

PostgreSQL 17 on Supabase, accessed with Drizzle ORM.

## Current state

| Table                                                    | Holds                                                                          |
| -------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `profiles`                                               | One row for each Supabase Auth user: name and roles                            |
| `families`                                               | The ownership boundary for children                                            |
| `family_members`                                         | The adults of a family. A user owns at most one                                |
| `student_profiles`                                       | A learner, managed by a family, linked to a login, or both                     |
| `teacher_student_relationships`                          | Not used. Teachers' links from before the platform was for families only       |
| `learning_groups`, `group_members`                       | Not used. Teachers' groups, from the same time                                 |
| `invitations`                                            | Open invitation links. Holds a hash of the token, never the token              |
| `subjects`, `grades`, `curricula`, `topics`, `subtopics` | The curriculum. Rows without an owner are shared and read-only                 |
| `questions`                                              | What a question is about, and its state. Belongs to one person                 |
| `question_versions`                                      | What it says, and its answer key. See [QUESTION_SCHEMA.md](QUESTION_SCHEMA.md) |
| `question_tags`, `question_tag_relations`                | A person's labels                                                              |
| `question_assets`                                        | Pictures. The files are in object storage                                      |
| `exams`, `exam_sections`, `exam_questions`               | An exam and its settings, and which questions it uses. Belongs to one person   |
| `exam_assignments`                                       | Which student was given which exam, with a deadline and a limit                |
| `exam_attempts`, `exam_attempt_questions`                | One try, with its own copy of the questions and answer keys                    |
| `exam_answers`                                           | What the student answered, with a sequence number                              |
| `grading_records`, `exam_results`                        | The score of each answer, what they add up to, and the parent's note           |
| `document_imports`                                       | An uploaded document, the job of reading it, and the draft exam made of it     |
| `document_import_pages`                                  | The text of each page, and where its picture is stored                         |
| `extracted_questions`                                    | What was found in a document, what its owner made of it, and the decision      |
| `import_answer_files`                                    | A file of answers added later, the job of reading it, and what it states       |
| `import_answer_suggestions`                              | Answers that a language model suggests, and the job of asking it               |
| `import_question_rereads`                                | One question to read again or that was missed, and what was read               |
| `student_sessions`                                       | Logins that a parent handed to a child. Never changed or deleted by users      |
| `app_settings`                                           | One row: registration and the AI choice. Server only                           |
| `ai_providers`                                           | Model, address, training choice and Vault key id, per AI provider. Server only |
| `ai_subject_models`                                      | The model that answers one subject's questions, when not the default. Server   |
| `ai_errors`                                              | The latest failures of the language model, for the admin page. Server only     |
| `backup_settings`, `backup_runs`                         | Where and when to back up, and the queue and history of backups. Server only   |
| `audit_log`                                              | Who changed which columns of the tables above. Nobody can read it by API       |

Triggers do what must happen whoever writes:

- Registering creates the profile, and for a student the student profile. The registration form's
  values arrive as untrusted metadata, so bad ones get a default.
- Creating a family makes the user its owner. Everyone else joins through `accept_invitation()`.
- Deleting a user deletes a family that has no adults left, with the children it manages. If other
  adults remain, the longest-standing one becomes the owner. A student who has a login keeps their
  profile.
- Every change to an account, a family, a student, a question, an exam, an assignment, a grade or an
  import is written to the audit log, without the values.
- While registration is switched off, no user can be added to `auth.users`.
- A published question version cannot be changed by anyone, and is deleted only with its question.
- The questions of an attempt, and the settings it started with, cannot be changed by anyone.

Only our server writes attempts, answers, results and grades, with the owner's rights, after a check in
the service. `authenticated` can read them under RLS, except `exam_attempt_questions.answer_key`, which it
has no grant for. A new column there needs a grant to be readable.

`exams.is_official` marks a copy of an official paper. The service refuses to add, remove or move its
questions, and approving a question of its document still puts it in, also after publishing. It guards
against changing the paper by mistake and is no access rule: its author can take the mark away.

An import may have a second file, with the answers (`answers_storage_key` and its type, both or neither).
Files of answers added later are in `import_answer_files`, and suggested answers in
`import_answer_suggestions`. Users can only read both, and `import_question_rereads` too: its rows name
files that the worker reads, and only the server takes over what was read.

The type of a question never changes, except between `short_answer` and `numeric` (migration
`0016_add_answer_files`, trigger `keep_question_type`).

The document worker connects as the owner too. Users cannot insert an import or change one, except to
delete it: the worker trusts its `storage_key`. Of a found question they can change only `edited`,
`status`, `reviewed_at` and `question_id`.

`app_private.in_student_mode()` tells whether the current login was handed to a child.
`graded_attempt_ids()` and `released_attempt_ids()` are the attempts whose results the user may see as
their author, and as the student's side.

Three foreign keys are checked at the end of the transaction, not at once: `exam_questions` to `questions`,
`exam_attempts` to `exam_assignments`, and `exams` to `subjects`. Deleting an account reaches those rows in
no particular order. The migration `0004_exams` sets this by hand, because Drizzle cannot express it.

Deleting an account deletes its exams, with their attempts and results.

Teachers were removed from the application on 2026-12-22, but not from the database, because that would
delete data. The migration `0005_close_teacher_access` ends the access that `teacher_student_relationships`
gave, and stops teachers' invitation links. The three unused tables, the `teacher` values of `account_role`
and `invitation_kind`, and `invitations.group_id` can be dropped by a later migration.
`grading_method` also has a value `teacher`: it means that a person gave the score, and is in use.

The migration `0003_question_bank` also adds the shared subjects, grades 1 to 12, and one example
curriculum for grade 5 of each subject. More shared content is added by migrations.

The migration `0000_foundation` prepares the ground:

- New objects in `public` give the API roles (`anon`, `authenticated`) no access. Supabase's default is
  full access.
- `app_private` is a schema for internal functions. The API does not expose it.
- `app_private.set_updated_at()` is the trigger function that maintains `updated_at`.

## Changing the schema

1. Edit or add a file in `packages/database/schema`, and export it from `schema/index.ts`.
2. `pnpm db:generate --name=what_changed` writes the SQL.
3. Read that SQL and add what Drizzle does not generate: grants and the `updated_at` trigger.
4. `pnpm db:migrate`, then `pnpm test:integration`.
5. Commit the schema and the migration together.

Never edit a migration that has been merged, and never change a hosted database from the dashboard.
Default privileges apply only to objects that the migration role creates.

## Every table

- Has a UUID key and timestamps: `primaryId()` and `timestamps()` from `schema/columns.ts`.
- Has the trigger:

  ```sql
  CREATE TRIGGER set_updated_at BEFORE UPDATE ON my_table
    FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();
  ```

- Has RLS enabled, and policies written with Drizzle's `pgPolicy`. An integration test fails if any
  table in `public` has RLS off.
- Grants each role only the operations that its policies cover, for example
  `GRANT SELECT, INSERT ON my_table TO authenticated;`. A policy without a grant gives no access.
- Hides everything from a locked account, in a restrictive policy. Drizzle does not know about these, so
  write it in the migration. An integration test fails if a table has none:

  ```sql
  CREATE POLICY "my_table_not_locked" ON "my_table" AS RESTRICTIVE FOR ALL TO authenticated
    USING (NOT (SELECT app_private.is_locked()));
  ```

- If a signed-in user can write it, refuses that in student mode, with a helper from
  `schema/student-mode-policies.ts`. An integration test fails if a table does not.
- Indexes its foreign keys, and has unique constraints for membership and idempotency.
- Has an explicit owner, such as a family, if its data belongs to one.

## Hosted projects

Use a separate Supabase project for each environment. `pnpm db:migrate` applies pending migrations to
`MIGRATION_DATABASE_URL`, or to `DATABASE_URL` when that is not set. Running it twice is harmless.
Use the session pooler or the direct connection for migrations, and the transaction pooler for the
application.

Backups are set up on the admin page: see `docs/BACKUPS.md`. They have to be running, and a restore tried,
before real student data is in the database. A new table is in them without doing anything, unless it
has a sequence or must stay out (`LEFT_OUT` in the worker's `backup.py`).
