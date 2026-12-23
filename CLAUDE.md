# Working in this repository

One person builds and runs StudyFlow. Take the shortest path from a request to the live application.

## From a request to production

1. One request, one branch, one pull request. Put follow-ups into it while it is open, and do not split
   work into pull requests that depend on each other.
2. Before pushing, run `pnpm verify`, plus the tests your change touches. CI runs all of them.
3. A merge into `main` deploys to production within a few minutes, and Dokploy does not wait for CI. Merge
   only when every check is green.

## Rules that keep a merge safe

- A migration must keep working with the version before it: see "Going back" in `docs/DEPLOYMENT.md`.
- If `main` gained a migration while you worked, regenerate yours, so that the numbers do not collide.
- Every new table needs row level security, and its own `_not_locked` policy (an integration test checks).
- The repository is public. Never commit secrets, personal data or real exam papers.
- Tests create accounts. Check that `NEXT_PUBLIC_SUPABASE_URL` and `DATABASE_URL` point to the local
  Supabase first: variables of the shell win over `.env`.

## Where things are

Commands are in `README.md`; decisions and conventions are in `docs/`.
