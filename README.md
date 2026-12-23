# StudyFlow

In the application itself the name is **Góc Làm Bài**.

Online exam and learning platform for parents who help their own children study and revise.

**Status:** Phase 4 (document import). People can register, manage student profiles, build a question
bank, also from existing PDF, Word and scanned exams, put exams together and assign them. Students take
them with autosave, and most answers are graded at once. See the [implementation plan](docs/IMPLEMENTATION_PLAN.md).

## Run it locally

You need Node.js 22.18 or later, [pnpm](https://pnpm.io/installation) and a running Docker.

```bash
pnpm install
cp .env.example .env     # works as it is with the local Supabase stack
pnpm supabase:start      # PostgreSQL, Auth, API, Studio; the first start downloads images
pnpm db:migrate
pnpm dev                 # http://localhost:3000
```

If you set the project up before Phase 2, copy the `R2_` lines from `.env.example` to your `.env`, then run
`pnpm supabase:stop`, `pnpm supabase:start`, `pnpm exec supabase seed buckets` and `pnpm db:migrate`.

`http://localhost:3000/api/v1/health` answers `"status":"ok"` when the database is reachable.
Supabase Studio is at `http://localhost:54323`. Emails, such as the one that confirms a new account,
arrive at `http://localhost:54324`. `pnpm supabase:stop` stops the stack and keeps its
data.

Imported documents wait until the [document worker](apps/document-worker/README.md) runs. It is a separate
Python program.

## Commands

| Command                              | What it does                                                           |
| ------------------------------------ | ---------------------------------------------------------------------- |
| `pnpm dev`                           | Development server                                                     |
| `pnpm build`, `pnpm start`           | Production build, and serving it                                       |
| `pnpm verify`                        | Format check, lint, types, unit tests and build                        |
| `pnpm test`                          | Unit tests                                                             |
| `pnpm test:integration`              | Database, RLS and Auth tests. Needs `supabase:start`                   |
| `pnpm test:e2e`                      | Browser tests of the production build. Needs `supabase:start`, `build` |
| `pnpm format`                        | Formats the code                                                       |
| `pnpm db:generate --name=add_things` | Writes a migration for the schema changes                              |
| `pnpm db:migrate`                    | Applies pending migrations                                             |
| `pnpm db:check`                      | Checks the migration history for conflicts                             |

Before the first `test:e2e`, install the browser:
`pnpm --filter @studyflow/web exec playwright install chromium`. The import test also needs the document
worker's Python packages: activate their environment first, or name its Python in `PYTHON`.

## Environment variables

They are validated at build and start, and the error names every variable that is missing or wrong.
Locally they live in `.env` at the root; when hosted, set them in Dokploy.

| Variable                                   | Needed           | Purpose                                                                          |
| ------------------------------------------ | ---------------- | -------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`                 | Build            | Supabase project URL                                                             |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`     | Build            | Publishable (or legacy anon) key. A secret key is refused                        |
| `DATABASE_URL`                             | Runtime (secret) | PostgreSQL. On Supabase Cloud, the transaction pooler, port 6543                 |
| `MIGRATION_DATABASE_URL`                   | Optional, secret | For `db:migrate` only: session pooler or direct connection, port 5432            |
| `R2_ENDPOINT`, `R2_BUCKET`                 | Optional         | File storage for pictures and imported documents. All four `R2_` values, or none |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | Optional, secret | See [DEPLOYMENT.md](docs/DEPLOYMENT.md)                                          |
| `OPENAI_API_KEY`                           | Optional, secret | Document worker only. Without it, simple rules find the questions                |
| `OPENAI_MODEL`                             | Optional         | Document worker only. `gpt-6.1-terra` by default                                 |

The `NEXT_PUBLIC_` values are compiled into the bundle, so each environment needs its own build.

## Documentation

- [Implementation specification](docs/IMPLEMENTATION_SPEC.md): the source of truth
- [Architecture](docs/ARCHITECTURE.md)
- [Database](docs/DATABASE.md)
- [Question schema](docs/QUESTION_SCHEMA.md)
- [Security](docs/SECURITY.md)
- [Deployment](docs/DEPLOYMENT.md): Docker, Dokploy and Supabase Cloud
- [Implementation plan](docs/IMPLEMENTATION_PLAN.md)
