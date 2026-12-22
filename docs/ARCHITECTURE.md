# Architecture

A modular monolith: one Next.js application, with PostgreSQL and Auth from Supabase. This describes
what exists now. [IMPLEMENTATION_SPEC.md](IMPLEMENTATION_SPEC.md) describes where it is going.

## Layout

| Path                                          | Holds                                                                  |
| --------------------------------------------- | ---------------------------------------------------------------------- |
| `apps/web/app`                                | Routes: pages, layouts and `/api/v1` handlers. Thin; no business logic |
| `apps/web/features/<module>`                  | Forms and Server Actions of a module, and what only they need          |
| `apps/web/components`                         | Presentational React. `components/ui` holds shadcn/ui components       |
| `apps/web/services/<module>`                  | Business logic, one folder per module of the specification             |
| `apps/web/lib`                                | Wiring: environment, database, Supabase clients, translations          |
| `apps/web/proxy.ts`                           | Runs before a request and refreshes the Supabase session               |
| `packages/database`                           | Drizzle schema, migrations, connection, `withUserContext`              |
| `packages/question-schema`                    | What a question can be. See [QUESTION_SCHEMA.md](QUESTION_SCHEMA.md)   |
| `packages/validation`                         | Zod schemas shared by more than one package, and environment parsing   |
| `supabase/config.jsonc`                       | The local development stack only                                       |
| `infrastructure/docker`, `docker-compose.yml` | Production images. See [DEPLOYMENT.md](DEPLOYMENT.md)                  |

The specification's remaining folders are created when something needs them:
`exam-engine`, `scoring-engine`, `ui`, `api-contracts`, `document-worker` and
`infrastructure/dokploy`. It asks for no empty packages.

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

## Decisions

**Two ways to the database.** Ordinary, permission-safe reads and writes can use the Supabase client,
under RLS. Sensitive operations (starting and submitting exams, grading, publishing, assigning) run
in a service through Drizzle, where they can use transactions. See [SECURITY.md](SECURITY.md).

**Auth calls go from the browser to Supabase.** Its rate limits count attempts per IP address. Sent
through our server, everyone would share one address, and one attacker could lock everybody out.

**A role is not a permission.** People choose parent, teacher or student when they register, which
anyone can do. The role decides which pages they see. Access to data comes only from relationships,
such as belonging to a family, or an invitation that the student's side accepted. The specification's platform admin will be separate from these roles,
and is not built.

**A child without an email address uses a parent's account.** The parent opens the child's page,
`/learn/<student>`, from their own login. The same page serves a student who has a login. While a
child uses it, the browser is still signed in as the parent, so the child can go back to the parent's
pages. That has to be settled before answer keys are visible there.

**Drizzle owns the schema.** Migrations live in `packages/database/migrations` and nowhere else. The
Supabase CLI has its own migration system, which is switched off, because two histories would
conflict.

**Packages are consumed as TypeScript source.** There is no build step for them: Next.js, Vitest and
Node.js 22.18+ all run the source. Imports within packages therefore end in `.ts`, and syntax that
cannot be erased, such as `enum`, is a type error.

**No Turborepo.** Two packages and one application do not need a task runner. pnpm is enough.

**One `.env` at the root.** Node.js loads it for every script. Variables that are already set win, so
hosted environments need no file.

**A question bank belongs to one person.** Not to a family or a group, because nothing asks for sharing
yet. The policies on `questions` are the only place that would change.

**Published versions never change.** Editing a published question starts a new draft beside it. An exam
will copy the published version, so nothing a teacher edits later reaches an exam that has begun.

**The question form does not use React Hook Form.** Its value is one nested document whose shape depends
on the question's type, and most fields are Tiptap editors. The same Zod schema checks it on both sides.

**Pictures go through our server.** It checks what the file really is before storing it. Reading one
redirects to a link that lasts five minutes. `aws4fetch` signs the requests; the AWS SDK would be far
larger. Locally, Supabase Storage stands in for R2 with the same protocol.

**Interface text is in `lib/i18n`.** Vietnamese defines the keys. Adding a locale without all of them
is a type error. Choosing a locale per user is not built.

**Versions held back.** Checked on 2026-12-22:

- TypeScript 6.0: `typescript-eslint` does not support 7 yet.
- ESLint 9: plugins of `eslint-config-next` do not support 10 yet. ESLint 9 is marked deprecated.
- Drizzle ORM 0.45: version 1.0 is a release candidate.

**Specified, but not installed yet.** The Python worker arrives with document import.

## API conventions

- Endpoints are under `/api/v1`. Request and response bodies have a Zod schema.
- `GET /api/v1/health` returns 200, or 503 when the database does not answer within three seconds.
  It never says why; the reason is in the server log.

- `POST /api/v1/question-assets` takes one picture as `application/octet-stream`, up to 5 MB, and answers
  with its id. `GET /api/v1/question-assets/:id` redirects to it, or answers 404.
- The specification's `/api/v1/questions` endpoints are Server Actions for now: only our own pages use
  them.

## Tests

| Kind        | Files                   | Runs against                                                   |
| ----------- | ----------------------- | -------------------------------------------------------------- |
| Unit        | `*.test.ts`             | Nothing external                                               |
| Integration | `*.integration.test.ts` | Local Supabase. Refuses a database that is not on this machine |
| End-to-end  | `apps/web/e2e`          | The production build and local Supabase, desktop and mobile    |

Integration tests fail, rather than skip, when the database is not running. GitHub Actions runs all
three on every pull request. It does not build the Docker image; Dokploy does, after a merge.
