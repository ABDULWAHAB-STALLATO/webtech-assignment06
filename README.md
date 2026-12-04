# SplitMate — Expense Splitter

DI-322 Web Technologies • Assignment 06 • Abdul Wahab

SplitMate tracks shared group expenses in PKR. Add expenses with equal or exact custom splits, calculate group balances, suggest the true minimum number of payments (up to 12 members), record settlements, and filter/edit/delete history.

## Live URL
Vercel deployment reported by the owner: https://webtech-assignment06-three.vercel.app

Original Sites deployment target: https://webtech-assignment06-three.vercel.app/?utm_source=chatgpt.com

The original Sites target was registered; that registration alone did not prove a live deployment. The owner subsequently reported a successful Vercel deployment at the URL above. Follow [the Vercel setup and data migration guide](docs/05-vercel-deployment.md) for configuration and verification details, including the sample-trip runtime investigation. Independent Cloudflare Worker + D1 and local Node/SQLite remain supported.

## Features
- Signup, login and logout; salted password hashes and server sessions.
- Create groups, invite using shareable link, join across accounts, max 12 members.
- Add/edit/delete expense, amount/description/date/category/payer/participants, equal and exact splits.
- Net balances and exact minimum payment suggestions; record partial or full settlements.
- Expense/settlement history with date, category and member filters.
- Responsive design, category spending chart and CSV export.

## Tech stack
Plain HTML/CSS/JS; JavaScript HTTP/Worker API; SQLite locally, Cloudflare D1 on Workers, or remote Turso/libSQL on Vercel. Use the latest Node.js 22.x (minimum 22.13 for local SQLite); the Vercel runtime is pinned to 22.x. No npm dependencies, API keys or external services are required to run locally. Turso uses Node's built-in fetch with its documented SQL-over-HTTP protocol; cloud deployment requires a database URL and private token. The actual AI tool was ChatGPT Work, not an independently verified free-tier session.

## Local setup
```bash
npm start
```
Open http://localhost:3000. The server initializes its SQLite database in `data/` (ignored by Git). No npm install is required. Optional environment variables: `PORT`, `DATABASE_PATH` (see `.env.example`; set via shell or Node's env-file flag). Stop the server with Ctrl+C.

### Test account (fictional)
Click **Explore a sample trip** at the login page for a fresh fictional demo account. It will display a seeded three-person trip with PKR 12,000 spent and two payments needed. No setup or real personal data required.

To seed a conventional instructor login account into a running instance:
```bash
npm run seed:demo
```
Email: `instructor@splitmate.example`  
Password: `SplitMateDemo26!`  
These are deliberately public example credentials, not real credentials or secrets. The seed command creates the account and trip using the application's API; it does not automatically seed any remote instance. Pass a live URL as an extra argument to seed against a verified running deployment. Use only fictional data in demo groups.

## Tests
```bash
npm test
npm run build
```
23 passing test blocks cover money parsing, exact/equal split, remainder, minimum transfers, settlements, multi-account invite flows, authorization, editing/deletion, input validation and login/logout. The complete workflow runs on both local SQLite and the Vercel handler with a SQLite-backed Turso protocol fixture. Additional checks cover migrations, transaction rollback, foreign keys, the 12-member trigger, safe configuration errors, persistence across new handlers/connections, and the optional live-verification runner's cleanup preserving existing data. Dedicated demo regressions check the complete sample ledger/session, JSON errors on a rejected HTTP batch, rollback on a failed split insert, and cleanup after a session failure following a committed demo batch. These are local tests, not a live Vercel deployment verification. The original local browser QA checked the sample dashboard, custom split rejection/acceptance, settle-up and category filter; no new visual changes were made.

After initializing/importing Turso, explicitly run `npm run db:verify` to exercise registration, login, sharing, splits and persisted ledger reads against that database. It creates unique fictional accounts and removes this run's generated data afterward. This command is separate from `npm test` and is never run automatically during builds.

The verifier now also creates the actual three-member sample trip, checks six splits, exact balances, its persisted session and isolation, and removes only that run's generated demo records. The owner supplied a successful live run including all these checks during the sample-trip investigation. `npm run db:diagnose` makes read-only v2/v3 protocol probes and prints sanitized statuses/errors. Database success in PowerShell does not establish that Vercel uses the same deployment/environment configuration.

On 4 December 2026, the user confirmed that the live Turso migration and all documented database verification checks passed in their own PowerShell terminal. This is separate from the assistant's local test results and earlier restricted-network failures; deployment and browser checks on the Vercel domain are still required.

## Deployment on Vercel from GitHub
Use **Other** as the framework, repository root as the Root Directory, `npm run build` as the Build Command, `dist/client` as the Output Directory and Node.js **22.x**. `vercel.json` supplies routing and security headers. Set server-only `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`; initialize a fresh database with `npm run db:migrate` using an ignored `.env.local`. Migrations do not run during builds. See [the complete setup guide](docs/05-vercel-deployment.md) before importing existing D1 data or deploying. Review and approve local changes before any commit or push.

## Deployment on a separate Cloudflare account (optional)
The project contains a Worker ES module build and D1 SQL migration. If using free Cloudflare tooling rather than the registered Sites deployment:
1. Install Node 22+; authenticate Wrangler (`npx wrangler login`).
2. Create database `npx wrangler d1 create splitmate`; replace the placeholder database ID in `wrangler.jsonc` (the ID is not a password).
3. Run `npx wrangler d1 migrations apply splitmate --remote`.
4. Run `npm run build`; then `npx wrangler deploy`.
5. Open the URL from Wrangler and test a demo account. Seed the instructor account using `npm run seed:demo -- https://YOUR-VERIFIED-URL`.
Do not commit secrets, tokens or private account credentials.

## Repository
- `public/` — interface assets
- `src/` — money logic, auth, database adapters, shared HTTP API and local/Vercel handlers
- `api/` and `vercel.json` — Vercel function and routing configuration
- `drizzle/` — SQL migration and journal
- `test/` — Node test runner
- `scripts/` — static/Worker build, explicit Turso schema setup and demo seed
- `docs/01-approach.md`, `docs/02-plan.md`, `docs/03-ai-log.md`, `docs/04-reflection.md` — required process documents

The ZIP preserves genuine Git development commits. Repository name required by the brief: **webtech-assignment06**, visibility **private**, instructor collaborator **syedrizwan-ali**. GitHub upload, acceptance of collaborator invitation and form submission are separate from a local Git repository or a hosting link.

## Limitations and academic disclosure
This is a coursework prototype, not a production financial service. Email verification, password recovery, rate limits, audit logs and member removal are not implemented. Only PKR; up to 12 members. It records payments, never transfers real money. The stated Dec 1, 2026 deadline was already past at development time. The project and documents were generated by ChatGPT with genuine implementation and test results, not an independent student process or a fabricated three-day record. Review the code and course requirements before submission.
