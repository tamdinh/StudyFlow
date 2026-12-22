# Implementation plan

The phases come from section 12 of the [specification](IMPLEMENTATION_SPEC.md). Each one is reviewed
before the next starts.

| Phase                              | Status      |
| ---------------------------------- | ----------- |
| 0. Foundation                      | Done        |
| 1. Identity and student management | In progress |
| 2. Question bank                   | Not started |
| 3. Exam engine                     | Not started |
| 4. Document import                 | Not started |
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
- First dashboards for parents, teachers and students, and an account page.

Part 2, in review:

- Invitation links: for another parent, for a student with a login, and for a teacher's students.
- Learning groups and teacher-student relationships.
- Deleting one's own account and data.

Not built:

- The platform admin.
- Linking a child's existing profile to a login that they get later.
