# Vercel and Turso deployment — SplitMate

## Analysis and scope

The inspected checkout points to `ABDULWAHAB-STALLATO/webtech-assignment06`, branch `main`, and began clean at commit `50e2593c4ccddf7c2e431df761a62b7faea5e00e`. The local folder contains two extraction directories named `webtech-assignment06`; these are not nested directories in Git. Vercel's Root Directory is the repository root (`./`), where `package.json`, `public/`, `api/` and `vercel.json` reside. Remote GitHub access could not be verified from this restricted session.

| Existing component | Analysis and compatibility change |
| --- | --- |
| `public/index.html`, `app.js`, `style.css` | Plain static interface using same-origin `/api` requests and invitation query parameters. No source changes. Build copies these exact bytes to `dist/client`. |
| `src/api.mjs` | Shared validation, registration/login, groups, invitations, expenses and settlements. Calls D1-shaped prepared statements and atomic batches. No business-logic changes. |
| `src/auth.mjs` | Uses Web Crypto, salted PBKDF2, hashed random session tokens, expiry and HttpOnly/SameSite cookies. Compatible with Node 22; Vercel's HTTPS Request causes Secure cookies. No signing secret is required because sessions are stored server-side. |
| `src/money.mjs` | Integer paisa, exact/equal splits and minimum payments. Platform independent; unchanged. |
| `src/db.mjs`, `local-db.mjs` | Existing D1 helpers and local SQLite adapter remain intact. Vercel uses the new remote Turso adapter; no local file, in-memory fallback or D1 binding is used in the Vercel function. |
| `drizzle/0000_initial.sql` | Existing SQLite tables, constraints, indexes and member-limit trigger reused unchanged. Migration runner splits on the existing statement markers so the trigger body remains a single SQL statement. |
| `scripts/build.mjs` | Originally emitted an embedded-assets Cloudflare Worker only. Now also emits static assets for Vercel. Original Worker output remains available for Wrangler and the local server. |
| `api/index.mjs`, `src/vercel.mjs` | A small Node Web Request/Response entry point calls the shared API. `/api/*` rewrites reach that entry point with the original URL. Shared modules stay outside `api/` so they are not deployed as separate functions. |
| `src/turso-db.mjs` | Parameterized SQL over HTTPS to Turso/libSQL. Enables foreign keys on each stream and closes it after use. Batches use conditional BEGIN/COMMIT/ROLLBACK so a failed statement cannot commit earlier writes. No automatic write retries. Credentials stay in server environment variables and Authorization headers. |
| Tests and documentation | Original tests retained, with the complete API workflow also run through the Vercel/Turso adapter. Assignment approach and reflection are unchanged; plan and AI log receive appended migration notes. |

The project stays dependency-free. The native Turso SDK is normally recommended by Turso; this project uses the documented HTTP protocol to retain its small existing stack. npm registry access was blocked (`EACCES`) in this session, so no package installation or Vercel CLI build was claimed.

## 1. Create a persistent database

Create a **Turso/libSQL (SQLite-compatible)** database in your Turso account, using the dashboard or the [official CLI](https://docs.turso.tech/cli/installation). For Windows, the CLI installation guide provides WSL guidance; the dashboard avoids needing a local CLI for a fresh database.

CLI equivalent, after installing and signing in:

```text
turso auth login
turso db create splitmate
turso db show splitmate --url
turso db tokens create splitmate --expiration 90d
```

Copy the database URL (`libsql://...turso.io`) and database read/write token privately. A read-only token cannot register accounts or save expenses. The example expires after 90 days; replace it in Vercel and redeploy before expiry. Choose a database location near the Vercel function's configured region where possible. See [Turso creation](https://docs.turso.tech/cli/db/create) and [database token options](https://docs.turso.tech/cli/db/tokens/create).

For an empty database, open PowerShell at the local repository root:

```powershell
Set-Location -LiteralPath 'F:\SEMESTER 5 - ITF24\WEB TECH\Ass BIG\webtech-assignment06\webtech-assignment06'
Copy-Item -LiteralPath .env.example -Destination .env.local
```

Edit `.env.local` privately in your editor. Set only the two cloud values to your real values:

```dotenv
TURSO_DATABASE_URL=libsql://YOUR-DATABASE-YOUR-ORG.turso.io
TURSO_AUTH_TOKEN=YOUR-PRIVATE-DATABASE-TOKEN
```

Then run:

```powershell
npm.cmd run db:migrate
npm.cmd run db:verify
```

The command loads `.env.local`, creates the existing assignment schema atomically and records `0000_initial` in `splitmate_migrations`. Running it again reports that the schema is up to date and preserves data. It never runs as part of a build or API request. No seed users are inserted automatically. Missing or invalid configuration fails explicitly; Vercel requests return a generic uncached 503 for missing configuration. Do not supply `DATABASE_PATH` as a cloud persistence solution.

`db:verify` is an explicit live check using the existing Vercel handler and the configured Turso database. It checks the schema, creates unique temporary fictional accounts, exercises signup/login/logout, invitations, equal/custom splits, edits/deletes, settlements, authorization and persistence across new handler instances. It then removes only the data created by that verification run. It requires an already initialized/imported schema, leaves pre-existing records intact and never runs during deployment builds. A network failure before the schema check creates no verification records.

`npm start` continues to use local SQLite, regardless of the Turso values. `PORT` and `DATABASE_PATH` are local-only. The two Turso variables are the only cloud variables the app needs. Do not add `NEXT_PUBLIC_`/`VITE_` prefixes, put tokens in `public/`, or paste them into Git commands. `.env`, `.env.*`, `.vercel/`, `.wrangler/`, local SQLite and `*.sql.dump` backups are ignored; `.env.example` intentionally contains placeholders only.

## 2. If you need to preserve existing Cloudflare D1 records

Skip this section for an empty database. Configuring Turso does not copy D1 records. No remote data was read, exported or changed in this session.

Pause writes to the old app for the transfer, keep D1 intact, and export a backup using the **actual** Cloudflare account/database configuration (the checked-in Wrangler database ID is still a placeholder):

```text
npx wrangler d1 export YOUR_ACTUAL_D1_DATABASE --remote --output=data/splitmate-d1.sql.dump
```

Create `data/` first if needed. This uses [Cloudflare's export command](https://developers.cloudflare.com/d1/best-practices/import-export-data/). Treat the dump as private: it includes emails, password hashes, invite codes and session hashes. Inspect the exported schema against `drizzle/0000_initial.sql`, including the `member_limit` trigger, foreign keys and indexes. Remove any D1-only internal metadata/PRAGMAs from a **copy**, if the importer rejects them; keep the original backup.

Use an unused Turso database name and import the full dump before running any schema initialization:

```text
turso db create splitmate-import --from-dump ./data/splitmate-d1.sql.dump
turso db show splitmate-import --url
turso db tokens create splitmate-import --expiration 90d
```

Run these where the CLI can access that local file (for example, the corresponding `/mnt/f/...` path in WSL). Turso documents [`--from-dump`](https://docs.turso.tech/cli/db/create). **Do not run `db:migrate` on a full imported SplitMate schema**: it is already initialized. The runner detects existing tables and refuses to recreate them; the application does not require a migration ledger to use imported tables.

Before cutover, compare row counts for `users`, `sessions`, `groups`, `members`, `expenses`, `splits`, `settlements`; run `PRAGMA foreign_key_check` (expect no rows); verify the trigger and three named indexes exist, and compare a real group's total and balances. Log in using an existing account on the new domain. Browsers will need to log in again because the old domain's cookie is not sent to Vercel. Keep the old database/backup until the new deployment has passed these checks. D1 and Turso will not synchronize after the copy, so continuing writes on both sites creates divergent ledgers.

## 3. Review changes and publish to GitHub only after approval

Run at the repository root:

```powershell
npm.cmd test
npm.cmd run build
git diff --check
git status --short
git diff
```

Review new untracked files as well as the tracked diff. Check that `.env.local`, backups and `.vercel/` are ignored. After you explicitly approve the changes, create a normal commit and push to `main` (or use your usual branch/PR workflow). No rebase, history rewrite, force push, new repository or reinitialization is needed. This session has made no commits or pushes.

## 4. Import the private GitHub repository into Vercel

1. In Vercel, choose **Add New → Project**, connect GitHub and grant Vercel access to the private repository `ABDULWAHAB-STALLATO/webtech-assignment06`. Authorizing only this repository is sufficient. See [Vercel's GitHub integration](https://vercel.com/docs/git/vercel-for-github).
2. Import that repository. Choose these settings (the tracked config supplies build/output/routing):

   | Setting | Value |
   | --- | --- |
   | Framework Preset | **Other** |
   | Root Directory | repository root, `./` |
   | Production Branch | `main` |
   | Node.js Version | **22.x** (also pinned in `package.json`) |
   | Build Command | `npm run build` |
   | Output Directory | `dist/client` |
   | Install Command | default; no third-party dependencies |
   | Function | `api/index.mjs`, Node runtime, maximum duration 30 seconds |

3. **Before clicking Deploy**, add these project Environment Variables for **Production**:

   | Name | Value | Scope |
   | --- | --- | --- |
   | `TURSO_DATABASE_URL` | actual `libsql://...turso.io` URL | server |
   | `TURSO_AUTH_TOKEN` | actual read/write database token | server, mark Sensitive where available |

   For Preview deployments, create and initialize a separate test database and supply that database's URL/token in the **Preview** scope. Add Development values only if you use Vercel local development. Never let unreviewed preview code access production records. `.env.local` on your PC is not uploaded as Vercel project settings. See [Vercel environment variables](https://vercel.com/docs/environment-variables).
4. Click **Deploy**. The build should report static assets and the Worker; Vercel publishes only `dist/client` and bundles the `api/` function from source. `dist/server`, `.openai`, SQL files and documentation are not public assets. Vercel does not run `npm start`, Wrangler or a long-running local server.
5. Open the returned HTTPS URL. If you change environment variables afterward, **Redeploy** so the new deployment receives them. Record the verified live URL in README/submission only after the checks below pass.

## 5. Live verification still required

These checks require the created accounts and actual deployment; they were not performed in the restricted local session:

1. Load `/`, `/style.css`, `/app.js` and an invitation URL `/?join=...`. Check the existing UI, browser console and Network tab. `/api/me` while logged out must return JSON 401, not HTML or a platform 404.
2. Register two accounts in separate browser profiles. Create a group in one, copy the invite and join in the other. Check that both accounts see the group. Duplicate email is rejected; a third nonmember cannot read it.
3. Save an equal expense such as PKR 100.01 between both accounts and check the shares sum exactly. Save a custom PKR 100 split of 40/60; reject 40/59. Edit and delete an expense; both clients' refreshed totals/balances must agree.
4. Record a partial settlement, refresh, log out and back in. Reopen the app in another session and after a redeploy: groups, expenses and payments must persist. Verify logout revokes access.
5. Verify cookies include `HttpOnly`, `SameSite=Lax`, `Secure`, and API responses use `Cache-Control: no-store`. Check Vercel function logs for failures without logging environment values or Authorization headers.
6. Optionally click **Explore a sample trip**; expect PKR 12,000 and two payments. To seed the deliberately public instructor example account, explicitly run `npm run seed:demo -- https://YOUR-VERIFIED-VERCEL-URL`. This writes fictional data to that database.

If `/api/*` returns a Vercel 404 or HTML, check Root Directory, whether `api/index.mjs` appears in deployment Functions, and whether `vercel.json` was included in the approved push. For 503, check both environment variable names/scopes and redeploy. For a JSON 500, check token expiration/permissions, the correct database URL and whether schema initialization/import completed. A successful static build alone does not verify the database.

## Verification recorded for this migration

- Original 11 tests passed before changes. Expanded suite: **18 passed, 0 failed**, including the full workflow through the Vercel handler and SQLite-backed Turso protocol fixture, transaction rollback and persisted login/data across reopened connections.
- Static/Worker build passed. Live Vercel routing, Turso credentials/network, actual D1 export/import and browser behavior on the Vercel domain remain unverified until account setup.
- A real local loopback HTTP smoke check passed for the static pages/invite query, signup/login/logout, group creation, expense storage and subsequent reads through the Vercel handler with the local protocol fixture. Exact public asset copies, excluded source/config paths, a build-time secret sentinel staying out of static output and retained Worker responses were also checked. This was not the Vercel routing emulator or a browser test.
- During the initial compatibility pass, no secrets were supplied and no real `.env.local` was created. The repository's original Git history and Cloudflare configuration were preserved; UI and business-logic source files were not changed, and nothing was committed or pushed.

## Credential follow-up — 4 December 2026 (PKT)

The user subsequently supplied Turso credentials. They were saved only to the ignored local `.env.local`, without printing their values or placing them in tracked files. A read-only live connection attempt failed with `fetch failed`, network code `EACCES`, because this agent session blocks outbound network access. The database contents/schema and token validity could not be verified, and no remote schema/data changes were made.

The optional `npm run db:verify` command was added and tested against the local SQLite-backed protocol fixture, including cleanup preserving an existing user. The expanded suite has **19 passing test blocks**. This does not change the live-verification limit. Run the setup/check commands above in your own terminal with network access; for a full imported schema, skip `db:migrate` and run `db:verify` directly. The Vercel environment variables still need to be set in the project's dashboard. Nothing has been committed, pushed or deployed.

## User-confirmed live results — 4 December 2026 (PKT)

The user subsequently confirmed that the live Turso database migration and all documented database verification checks passed successfully in their own PowerShell terminal. Database initialization and the `db:verify` workflow are therefore recorded as passed based on that user confirmation, not as assistant-executed live tests. The earlier restricted-session failures remain historical observations. No further initial migration is needed for this initialized database; `db:migrate` remains available for fresh databases and repeatable setup checks.

The user also approved a normal commit and push to the existing private GitHub `main` branch. Prior Git history, the origin URL and repository visibility are to be preserved. Actual Git operation results are reported after execution. Vercel import, server environment variables, deployment and final-domain browser checks remain the deployment steps still to complete.

## Sample-trip investigation after Vercel deployment — 4 December 2026 (PKT)

The owner reported deployment at `https://webtech-assignment06-three.vercel.app` and a sample-trip HTTP 500 whose server log contained Turso HTTP 400. The owner then ran `npm run db:diagnose`: all eight read-only v2/v3 execute/batch/transaction-shape probes returned HTTP 200. They also supplied a successful updated `npm run db:verify`, including the actual demo's three members, two expenses, six splits, balances, payments, persisted session, isolation and cleanup. Those are real-database checks from the owner's terminal, not proof of the deployed runtime's current settings.

The API now awaits the demo inside its existing catch block, so asynchronous errors return the normal JSON error response. The adapter includes redacted protocol details in server errors to diagnose the deployed rejection; credentials and bound values are removed. No endpoint/batch-format change or schema migration is needed based on the successful protocol/live-demo results.

To finish the deployed check, confirm the newest Vercel deployment contains these source changes and has the intended Production Turso URL and read/write token. Compare configuration privately; do not paste environment values into logs or issue reports. Retry the sample button. If it still fails, inspect `protocolDetail` and status/operation in the Vercel function log from that same attempt; distinguish malformed requests, SQL/authorization errors and deployment/environment differences using the actual rejection. This follow-up was prepared for review; no deployment success or fix of the original remote rejection is claimed without that evidence.
