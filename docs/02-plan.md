# Implementation plan — Assignment 06
**Planning recorded before feature implementation.** Estimates are prospective, not a claim that three days of work have already occurred. Drafted with ChatGPT.

## Tasks and estimates
| Phase | Task | Estimate | Priority |
|---|---|---:|---|
| Day 1 | Read brief, clarify scope, model, wireframes, hand tests | 1.5 h | Must |
| Day 1 | Integer money parsing, equal/custom and exact settlement algorithm + unit tests | 2 h | Must |
| Day 1 | SQL schema, password/session API | 2 h | Must |
| Day 2 | Create/join groups and role checks | 1.5 h | Must |
| Day 2 | Expense create/edit/delete and split validation | 2 h | Must |
| Day 2 | Balance summary, settle up, combined history API | 2 h | Must |
| Day 3 | Responsive interface and API integration | 3 h | Must |
| Day 3 | API/integration tests, security and mobile review | 2 h | Must |
| Day 3 | Deployment, README, AI log, reflection | 1.5 h | Must |
| Day 3 | Category chart and CSV export | 1 h | Nice |
| Later | Receipt OCR, percent splits, notifications | 3+ h | Nice |

## Data model
```mermaid
erDiagram
  USERS ||--o{ MEMBERS : joins
  GROUPS ||--o{ MEMBERS : contains
  USERS ||--o{ SESSIONS : authenticates
  GROUPS ||--o{ EXPENSES : records
  EXPENSES ||--|{ SPLITS : allocates
  USERS ||--o{ EXPENSES : pays
  USERS ||--o{ SPLITS : owes
  GROUPS ||--o{ SETTLEMENTS : records
  USERS ||--o{ SETTLEMENTS : sends
  USERS ||--o{ SETTLEMENTS : receives
```

- users: id, name, email (unique), password hash, salt
- sessions: hashed token, user id, expiration
- groups: id, name, owner id, invitation token
- members: group id + user id (composite key), joined time
- expenses: id, group id, payer id, creator id, amount (integer paisa), description, date, category, split mode
- splits: expense id + participant id, share (integer paisa)
- settlements: id, group id, sender id, recipient id, amount (integer paisa), date, creator id

## User flows
1. **Add expense:** sign in → select group → Add expense → enter amount, description, date, category, payer → select participants → equal/custom → submit → server checks membership, split sum and amount → save transaction → refresh dashboard/history.
2. **Settle up:** open suggested payments → select Record payment → review sender/recipient/amount/date → confirm → server checks group membership and amount → store → refresh balances. User can also record a partial payment.
3. **Join:** copy group link → invitee opens link → signs up/logs in → joins group → dashboard loads.

## Key screens (wireframes)
```text
AUTH                     GROUP DASHBOARD
+--------------------+   +-----------------------------+
| SplitMate          |   | SplitMate       Account     |
| Email              |   | Groups     | Murree Trip    |
| Password           |   | + Create   | Copy invite    |
| [ Log in ]         |   |            | [Add expense]  |
| [ Create account ] |   |            | Spent | Balance|
| [ Try demo ]       |   |            | Who owes whom  |
+--------------------+   |            | Record payment |
                         |            | History/filter |
                         +-----------------------------+

ADD / EDIT EXPENSE             SETTLEMENT
+-------------------------+   +-----------------------+
| Description  [_______]  |   | From      [Usman v]   |
| Amount       [_______]  |   | To        [Ali   v]   |
| Date [____] Category[v] |   | Amount    [4000.00]   |
| Paid by [Ali v]         |   | Date      [_______]  |
| Participants [x][x][x]  |   | [Record payment]      |
| Equal / Exact amounts   |   +-----------------------+
| Share totals / error    |
| [Cancel] [Save expense] |
+-------------------------+
```
On a phone the group menu and cards stack; expense forms use the available width.

## Hand-calculated test cases (expected before coding)
| ID | Input | Expected result |
|---|---|---|
| T1 | PKR 9000 paid by A, 3000 by B, shared with A/B/C | A +5000, B -1000, C -4000; two transfers B→A 1000 and C→A 4000 |
| T2 | PKR 100 equal split A/B/C, A first ID | A 33.34; B 33.33; C 33.33; sum 100.00 |
| T3 | PKR 500 paid by A; custom A 100, B 150, C 250 | A +400, B -150, C -250 |
| T4 | PKR 500 custom A 100, B 100, C 200 | Reject because shares sum to 400 |
| T5 | From T1 record C→A PKR 2500 | A +2500, B -1000, C -1500 |
| T6 | A +8, B +7, C +6, D -9, E -8, F -4 | Can partition (A,E) and (B,C,D,F); minimum four payments (not necessarily five) |
| T7 | Expense PKR 90 paid by A, split only B/C | A +90, B -45, C -45 |
| T8 | All balances 0 | No suggested payments |
| T9 | Edit or delete expense | Recompute from stored rows; no stale cached balances |
| T10 | Invalid money, duplicate participant or outsider | Reject, no write |
| T11 | Nonmember attempts read/update | 403 or 404, no exposure |
| T12 | Mobile width, full forms and dashboard | No horizontal page scroll, readable and usable |

Use Node's built-in test runner and an in-memory database for API integration; inspect responsive layout in an installed browser if available. Test setup and commands will be in README. Changes to this plan must be appended, not rewritten.

## Changes — 4 December 2026 (PKT)
- The implementation used Node's built-in SQLite adapter and a Worker-compatible API rather than a separate framework server. No package installation is needed. The hosting registration was initiated on Sites; a portable Wrangler configuration is included for independent Cloudflare deployment.
- Work occurred during one AI-assisted session after the stated deadline, not the three-day schedule. The genuine commits are retained; no dates are altered.
- Added two stretch features only after the core API and tests: category chart and filtered CSV export. Omitted OCR, notifications and percentage splits to protect MVP scope.
- Initial preview startup used port 3000 while the preview expected 4173; changed the Node server to honor CLI host/port options.
- Manual browser QA covered desktop layout, example balances, invalid/valid custom split, payment recording and category filtering. Mobile CSS is included, but the preview environment did not provide a verified mobile viewport; independent mobile testing remains.

## Additional deployment request — 4 December 2026 (PKT)
- The user requested GitHub-to-Vercel deployment compatibility while retaining the existing application and assignment records. Added a thin Node function, static build output and a persistent Turso/libSQL adapter; original UI, money/auth/API logic, schema and Cloudflare/local support remain unchanged.
- Added explicit schema setup, private environment-variable guidance and local adapter/persistence tests. Detailed remaining account setup and D1 transfer steps are in `docs/05-vercel-deployment.md`. Cloud deployment and data transfer are not claimed as completed. Changes remain uncommitted and unpushed pending user approval.
