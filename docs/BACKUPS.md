# Backups

The document worker backs up the database and the uploaded files, encrypted, to any storage that speaks
the S3 protocol: Cloudflare R2, Amazon S3, Backblaze B2, MinIO and others. The administrator sets this
up at `/admin/backup` ("Sao lưu").

## Set it up

1. At the storage service, create a bucket for backups and a key that may read, list, write and delete
   in that bucket only. Do not use the bucket of the uploaded files. A different provider or account
   survives more than a second bucket in the same one.
2. On `/admin/backup`, enter the address, bucket, key and an encryption password of at least 12
   characters. **Keep the password somewhere else too**, such as in a password manager: the copy in
   Supabase Vault is lost with the project, and without it a backup cannot be opened.
3. Press "Kiểm tra kết nối", save, and press "Sao lưu ngay". The history shows the result.

The schedule is daily or weekly, at an hour in Vietnam. The page keeps the newest backups that
succeeded, 14 unless you change it, and deletes older ones. The page shows a failure; nothing else
announces one, so look at it from time to time.

The worker makes one backup at a time and reads no documents meanwhile. The first one copies every file
and takes a few minutes per thousand files; later ones copy only new files.

## What is in a backup

```text
<folder>/database/<UTC time>.tar.gz.gpg     the rows of every table of the app, and of the accounts
<folder>/files-<password version>/....gpg   each uploaded file, copied once
```

- **In:** every table in `public`, and `auth.users`, `auth.identities` and `auth.mfa_factors`, all as of
  one moment. Uploaded files and pictures.
- **Not in:** the tables' definitions (the migrations in this repository have them), sessions (everyone
  logs in again), the keys in Vault (enter the AI keys and the backup settings again), and settings of
  the Supabase project, the server and DNS.

A deleted account stays in the backups until they are older than the number that is kept. A new
password starts a new set of files, and older backups still open with the older password.

## Restore

Into a **new, empty** Supabase project. The command refuses a database that has accounts.

1. Check out the version of the app that made the backup (the command says if the migrations differ),
   and apply its migrations to the new project: `MIGRATION_DATABASE_URL=... pnpm db:migrate`.
2. Set up the worker's Python environment (`apps/document-worker/README.md`), with `gpg` installed.
3. In a terminal, with the values of the backup storage and of the **new** project:

```bash
export BACKUP_ENDPOINT=... BACKUP_BUCKET=... BACKUP_ACCESS_KEY_ID=... BACKUP_SECRET_ACCESS_KEY=...
export BACKUP_FOLDER=studyflow BACKUP_REGION=auto
export RESTORE_DATABASE_URL=...   # the new project's session pooler string (port 5432)
export RESTORE_R2_ENDPOINT=... RESTORE_R2_BUCKET=... RESTORE_R2_ACCESS_KEY_ID=... RESTORE_R2_SECRET_ACCESS_KEY=...
cd apps/document-worker/src
python -m document_worker.restore --list
python -m document_worker.restore          # the newest; or name one from the list
```

It asks for the password. The database is restored all at once or not at all. Without the
`RESTORE_R2_*` variables the files are left out. Then point the app at the new project, log in, and
enter the AI keys and backup settings again.

To only look inside a backup, without this program: `gpg --output backup.tar.gz --decrypt <file>`.

## Tested

A backup of the local stack was restored into a reset one on 2026-12-23: accounts, data and files came
back, and a password worked. **A restore into a hosted Supabase project has not been tried.** Try it
before real student data depends on it, and again from time to time.
