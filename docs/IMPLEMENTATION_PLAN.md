# Implementation plan

The phases come from section 12 of the [specification](IMPLEMENTATION_SPEC.md). Each one is reviewed
before the next starts.

| Phase                              | Status      |
| ---------------------------------- | ----------- |
| 0. Foundation                      | In review   |
| 1. Identity and student management | Not started |
| 2. Question bank                   | Not started |
| 3. Exam engine                     | Not started |
| 4. Document import                 | Not started |
| 5. Learning analytics              | Not started |
| 6. Improvements                    | Not started |

## Phase 0

Done: monorepo, Next.js and TypeScript, Supabase clients and local stack, Drizzle and the first
migration, environment validation, shared Zod schemas, shadcn/ui theme and first component, unit,
integration and browser tests, CI, documentation.

Open:

- Connect a hosted Supabase project. Everything so far ran against the local stack.
- Deploy to Dokploy. The images and the [guide](DEPLOYMENT.md) are ready, but no real deployment has been made.

## Phase 1, proposed order

Each step is one reviewable pull request that includes its RLS policies and tests.

1. `profiles`, created together with the Auth user, and the audit log.
2. Registration, login, logout and password reset.
3. Families and members, then student profiles with or without a login.
4. Learning groups, teacher-student relationships and invitations.
5. Dashboard shells for parents and teachers, and for students.
6. Account management and data deletion.

Decisions needed first:

- How does a student without an email address sign in? For example: a parent opens the student's
  profile from their own account, or the student gets a username and PIN.
- Can anyone register, or only people with an invitation?
- Is email confirmation required? If so, which service sends the email?
