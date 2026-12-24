# Deployment

StudyFlow runs as Docker containers on a server managed by [Dokploy](https://docs.dokploy.com). The
database and Auth are on Supabase Cloud.

```text
Browser -> HTTPS (Traefik, run by Dokploy) -> web container -> Supabase Cloud
                                              migrate container (runs first, then exits)
                                              worker container (reads imported documents)
```

| File                                      | Purpose                                                        |
| ----------------------------------------- | -------------------------------------------------------------- |
| `infrastructure/docker/web.Dockerfile`    | Builds `app` (`migrate` and `web` in one), `web` and `migrate` |
| `infrastructure/docker/worker.Dockerfile` | Builds `worker`, the Python program that reads documents       |
| `docker-compose.yml`                      | What Dokploy, or any Docker host, runs                         |
| `docker-compose.local.yml`                | Addition for trying the containers on your own computer        |

Checked on 2026-12-22: the containers were tested against the local Supabase stack. The steps for
Dokploy and Supabase Cloud follow their documentation and have **not yet been run** on real
accounts. Correct this guide during the first deployment.

## Try the containers locally

For everyday development use `pnpm dev`. This runs what production runs:

```bash
cp .env.example .env     # unless you have one
pnpm supabase:start
docker compose -f docker-compose.yml -f docker-compose.local.yml up --build
```

Open `http://localhost:3000`. On Windows and macOS, first turn on **Enable host networking** in Docker
Desktop, under Settings > Resources > Network. Stop with Ctrl+C.

## First deployment

Do all of this once for each environment. Staging and production need separate Supabase projects,
passwords and Dokploy services.

### 1. Supabase

1. Create a project at [supabase.com](https://supabase.com/dashboard), in a region near your users. Save
   the database password in a password manager.
2. Choose **Connect** in the project and copy two connection strings. Take them from there, since the
   host name cannot be guessed:
   - **Transaction pooler** (port 6543), for `DATABASE_URL`.
   - **Session pooler** (port 5432), for `MIGRATION_DATABASE_URL`. The direct connection also works, but
     only from a server with IPv6, unless you buy Supabase's IPv4 add-on.
3. In both, replace the password placeholder and add `?sslmode=require` at the end. Percent-encode
   special characters in the password: `#` becomes `%23`, for example.
4. Copy the project URL and the **publishable** key. Never use the secret key here.
5. Under **Authentication**:
   - In URL Configuration, set the **Site URL** to `https://<domain>`, and add
     `https://<domain>/auth/callback/*` to the **Redirect URLs**. Without them, links in emails lead to
     the wrong place.
   - In the Email provider's settings, keep **Confirm email** on, set the minimum password length to 8 and
     turn on **Secure password change**, so that a login older than a day cannot set a new password without
     signing in again.
   - Set up **custom SMTP** with an email service. Supabase's built-in one sends only to members of your
     Supabase organization, two emails an hour, so nobody else can register or reset a password. See
     [Supabase's guide](https://supabase.com/docs/guides/auth/auth-smtp).

### 2. Server and domain

1. Get a Linux server with at least 2 GB of memory and 30 GB of disk. Ports 80, 443 and 3000 must be
   free.
2. [Install Dokploy](https://docs.dokploy.com/docs/core/installation), then open
   `http://<server-ip>:3000` at once and create the admin account.
3. At your DNS provider, add an A record from the application's domain to the server's IP address.
4. Give the Dokploy dashboard its own domain with HTTPS. When that works, disable access through port 3000.

### 3. Dokploy

1. Connect GitHub as a Git provider, with access to this repository only.
2. Create a project, and in it a **Compose** service of type Docker Compose. Select this repository, the
   branch to deploy and the compose path `./docker-compose.yml`.
3. In the service's environment settings, enter:

   ```dotenv
   NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   DATABASE_URL=postgresql://...:6543/postgres?sslmode=require
   MIGRATION_DATABASE_URL=postgresql://...:5432/postgres?sslmode=require
   ```

   Pictures in questions and document import also need [step 5](#5-files-pictures-and-document-import).

   To have an [admin page](#the-administrator), also set `ADMIN_EMAILS`.

4. In **Domains**, add the domain with service `web`, container port `3000`, HTTPS on and Let's Encrypt
   as the certificate provider.
5. Deploy.

Instead of one Compose service you can use [two Applications](#applications-instead-of-compose), which can have
preview deployments.

### The administrator

`ADMIN_EMAILS=you@example.com` in the web application's environment makes that login the administrator, who
finds **Quản trị** in the menu: the list of accounts, locking and deleting them, and switching registration
off. Separate several addresses with commas. Register the account and confirm its email first: whoever
confirms that address is the administrator.

### 4. Check

- The `migrate` log ends with "The database is up to date."
- `https://<domain>/api/v1/health` answers `"status":"ok"`.
- `http://<domain>` redirects to HTTPS.
- The `worker` log says "Ready", or that file storage is not set up.

### 5. Files: pictures and document import

Without this everything else works, but the question editor has no picture button, and documents cannot be
imported.

1. In the [Cloudflare dashboard](https://dash.cloudflare.com), open **R2** and create a bucket. Leave
   public access off.
2. Under **Manage API tokens**, create a token with **Object Read & Write** permission for this bucket
   only. Copy the access key ID, the secret access key and the S3 endpoint; the secret is shown once.
3. Add these to the service's environment settings in Dokploy, and deploy again:

   ```dotenv
   R2_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
   R2_BUCKET=<bucket name>
   R2_ACCESS_KEY_ID=...
   R2_SECRET_ACCESS_KEY=...
   ```

   Set all four or none: the application refuses to start with only some of them. Use a separate bucket for
   each environment.

### 6. AI (optional)

Without AI, simple rules find the questions in a document. They manage ordinary multiple-choice exams, but
not formulas in PDF files, reading passages or unusual layouts. To use a language model:

1. Create a key at a provider. **Set a monthly budget or spending limit there**, and check whether it stops
   requests or only warns. Registration is open to anyone, and every account may import 20 documents a day.
2. As the [administrator](#the-administrator), open **Quản trị → AI đọc đề**, choose the provider, and enter
   the key and the model. **Kiểm tra kết nối** sends the provider a tiny picture in the shape of a real
   request, which costs next to nothing, and shows the provider's answer when it is turned down. **Lưu và dùng**
   takes effect with the next document; nothing needs a restart.

When the model fails for any reason, the rules read the document instead. **Lỗi AI gần đây** on the same page
lists the latest failures, with the provider's answer.

**Model trả lời câu hỏi** on the same page names the models that suggest answers to questions without one: a
default one, and others for Toán, Tiếng Anh and Khoa học. Each can be of another provider and have its own
key, and has to read pictures too. A subject without its own model uses the default one. While there is no
default, the model that reads documents does it.

The key is stored encrypted in [Supabase Vault](https://supabase.com/docs/guides/database/vault) and is not
shown again. **Tắt AI** goes back to the rules.

Instead of the admin page, the worker's environment can name the provider. This applies only while nothing
has been chosen on the admin page: add `AI_PROVIDER`, the key and, if you like, `AI_MODEL`, and deploy again.

| Provider                                     | `AI_PROVIDER` | Settings of the key                   | Model without `AI_MODEL` |
| -------------------------------------------- | ------------- | ------------------------------------- | ------------------------ |
| [OpenAI](https://platform.openai.com)        | `openai`      | `OPENAI_API_KEY`                      | `gpt-6.1-terra`          |
| [Anthropic](https://platform.claude.com)     | `anthropic`   | `ANTHROPIC_API_KEY`                   | `claude-opus-5-6`        |
| [Google Gemini](https://aistudio.google.com) | `gemini`      | `GEMINI_API_KEY`                      | `gemini-4-hydrogen`      |
| [OpenRouter](https://openrouter.ai)          | `openrouter`  | `OPENROUTER_API_KEY`                  | None: set `AI_MODEL`     |
| Another service                              | `compatible`  | `AI_BASE_URL`, `AI_API_KEY` if needed | None: set `AI_MODEL`     |

A server with `OPENAI_API_KEY` and no `AI_PROVIDER` uses OpenAI, as before, and `OPENAI_MODEL` still works.
A key of another provider does nothing without `AI_PROVIDER`. The `worker` log names the model of each
document.

The model has to read pictures and to answer in a JSON schema. Names of models change often, so take them
from the provider's own list.

What to know about each:

- **Anthropic:** `claude-sonnet-5-6` costs half as much as the default, and `claude-haiku-5-5` much less.
  When a safety filter declines a document, a current Claude model hands it to another Claude model.
- **Gemini:** use a key of a project with billing. In the unpaid tier, Google may use what is sent to improve
  its products, and people may read it
  ([terms](https://ai.google.dev/gemini-api/terms)).
- **OpenRouter:** the model is written `company/model`, such as `google/gemini-4-hydrogen` or
  `anthropic/claude-sonnet-5.6`. The worker only asks for companies behind a model that can answer in a JSON
  schema. **A company may keep what is sent and train with it**, which is usual for free models (`:free`),
  unless you untick that box in the OpenRouter part of the admin page. It is ticked at first. Your account's
  [privacy settings](https://openrouter.ai/settings/privacy) apply as well: while either one shuts such
  companies out, those models fail with "No endpoints found matching your data policy".
- **compatible:** any service with OpenAI's Chat Completions API, for example one that you run yourself.
  Its address (`AI_BASE_URL`) usually ends in `/v1`. From a container, `localhost` is the container itself.

The contents of imported documents are then sent to that company. The upload page tells people that they go
to the AI provider that the server's owner chose.

## Applications instead of Compose

Dokploy has preview deployments for services of type **Application** only. An Application runs one
container, so the platform needs two of them. Both use this repository, the build type **Dockerfile** and the
Docker context path `.`; without that path Dokploy builds from the Dockerfile's own folder and fails.

| Setting         | Web                                    | Worker                                    |
| --------------- | -------------------------------------- | ----------------------------------------- |
| Dockerfile path | `infrastructure/docker/web.Dockerfile` | `infrastructure/docker/worker.Dockerfile` |
| Build stage     | `app`                                  | `worker`                                  |
| Build arguments | The two `NEXT_PUBLIC_` variables       | None                                      |
| Environment     | All of step 3, and the `R2_` variables | `DATABASE_URL`, `R2_`, step 6             |
| Domain          | Port `3000`, HTTPS                     | None                                      |
| Memory limit    | None                                   | 2 GB                                      |

`app` applies pending migrations and then starts the server. The stage `web` does not: with it, a new
version runs on an old database. The migration's messages are at the start of the web log.

Both Applications deploy at once, so a new worker may start before `app` has migrated. It then waits, and
its log says so.

After changing the domain, change the Site URL and Redirect URLs in Supabase too (step 1).

**Previews** need a Supabase project of their own with test data only:

- Enter its values in the preview settings, as environment variables and as build arguments. **Never enter the
  production `DATABASE_URL`**: a preview applies the pull request's unmerged migrations to its database.
- In that project, add `https://*.sslip.io/auth/callback/*` to the Redirect URLs, or your own preview domain.
- Dokploy warns against previews for public repositories, since a pull request runs its code on your
  server. If this repository is public, keep **Require Collaborator Permissions** on.
- Previews share the test database. Two pull requests with different migrations can break each other's preview;
  reset the database then.

## Later deployments

The whole way from a change to production:

1. Push a branch and open one pull request. CI takes a few minutes.
2. When every check is green, merge. Auto deploy builds and replaces the containers.

There is nothing else to run: migrations are applied by the new version as it starts. Dokploy does not wait
for CI, so do not merge or push to the deployed branch while a check is red or still running.

CI does not build the Docker images, to save GitHub Actions minutes, so a Docker problem shows up first in
Dokploy's build log. Before merging a change to the Dockerfile, the compose files or the workspace
packages, [try the containers locally](#try-the-containers-locally).

Each deployment builds the images, applies pending migrations and then replaces the `web` and `worker`
containers. A document that was being read goes back into the queue.
Expect a few seconds of downtime. If a migration fails, the new `web` container does not start:
read the `migrate` log, fix the cause and deploy again.

Changing a `NEXT_PUBLIC_` value needs a new build, because it is compiled in. The other variables need
only a redeploy.

## Going back

Deploy the previous commit. Migrations are not undone, so a migration must keep working with the
version before it. To remove a column, stop using it in one release and drop it in a later one.

## Backups

Set them up on the admin page before real students use the platform: see `docs/BACKUPS.md`. The worker
makes them, so it has to be running. Supabase's Pro plan also makes a daily backup of the database and
keeps seven days; the Free plan has none to rely on, and neither covers the files in R2.

## When something is wrong

| Symptom                                                                | Likely cause                                                                                                                                                                           |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Build stops with "Invalid environment variables"                       | The named variable is missing, or a secret key was used as the publishable key                                                                                                         |
| Compose says a variable is required                                    | It is not in the service's environment settings                                                                                                                                        |
| `migrate` cannot connect: `ENETUNREACH`                                | Direct connection from a server without IPv6. Use the session pooler                                                                                                                   |
| `migrate` cannot connect: password authentication failed               | Wrong password, or special characters that are not percent-encoded                                                                                                                     |
| Registering says the email cannot be sent to the address               | No custom SMTP, so Supabase only emails members of your organization                                                                                                                   |
| Registering says the system could not send the email                   | The custom SMTP settings are wrong. Auth logs show the provider's answer. `525 5.7.1 Unauthorized IP address`: the provider allows only listed IP addresses, so turn that off for SMTP |
| Registering says the server has an error                               | A database error. In Auth logs: "Database error saving new user"                                                                                                                       |
| A link in an email opens the wrong address                             | Site URL or Redirect URLs are not set                                                                                                                                                  |
| Health check answers 503                                               | The database is unreachable or paused. The `web` log has the reason                                                                                                                    |
| Importing says the server has no file storage                          | The four `R2_` variables of step 5 are missing                                                                                                                                         |
| An imported document keeps waiting                                     | The `worker` container is not running. Its log has the reason                                                                                                                          |
| "Cài đặt AI trên máy chủ chưa đúng"                                    | The model failed and the rules found nothing either. **Quản trị → AI đọc đề** shows the provider's answer                                                                              |
| The worker stops with "… is missing" or "AI_PROVIDER has to be one of" | The settings of step 6 are incomplete or misspelled                                                                                                                                    |
| Domain answers 404 or 502                                              | Wrong service or port in Domains, or not redeployed after adding it                                                                                                                    |
