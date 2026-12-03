# Approach — Expense Splitter
**DI-322 Web Technologies • Assignment 06 • Abdul Wahab**

**Authorship note:** This is an AI-assisted design draft produced from the assignment brief before the feature code. The alternatives and reasons below are the assistant's proposed engineering decisions, not a claim that I independently researched or tested them. I need to review them and be able to explain the implementation.

## 1. Understanding the problem
The target users are students sharing a hostel room, friends on a trip and coworkers sharing lunch. The issue is not simply dividing a bill equally: people pay different bills for different subsets of members. The group needs a single record of what actually happened and a clear answer to who should pay whom.

Two approaches are a personal bill calculator with no account, or a shared ledger that everyone joins. I prefer the shared ledger design because a calculator cannot keep a reliable history across devices. The system assumes one currency (PKR), groups of up to 12 people, each expense has one payer, and each participant has an account. A payer can also be a participant. Negative or zero expenses are rejected. An exact split can include a zero share but must sum to the expense. Real money never moves through the app; settlements only record actual payments. Bank integrations, currency conversion, recurring invoices and receipt OCR are outside the MVP because they add complexity unrelated to the calculation.

## 2. Breaking down the work
I would build calculation functions first, then persistence and authentication, then groups/invitations, expenses and settlements, and finally the dashboard, history and tests. An alternative is starting with UI mockups and connecting the money calculations later. Mockups are useful for planning but the calculations and authorization should be tested independently first: a beautiful page with incorrect balances is not useful. The exact settlement search and custom split validation are the riskiest parts. The plan includes hand-calculated examples before implementation.

## 3. Stack and data model
| Choice | Options considered | Reason for selected option |
|---|---|---|
| UI | React vs plain HTML/CSS/JS | Plain JS has no build dependency and demonstrates DOM, forms and fetch from this course. |
| Server | Managed backend vs own JS API | A small JS HTTP/Worker API provides explicit input validation and permissions and keeps frontend/backend in one language. |
| DB | localStorage vs relational SQLite/D1 | Browser storage isolates users by device; SQLite and compatible D1 support shared data and constraints. |
| Auth | Hosted auth vs custom password + session | A small same-origin session implementation is portable and teaches auth. Passwords must be salted/hashed, tokens random, cookies HttpOnly. Managed auth would be preferable for a production financial service. |
| Hosting | Free Cloudflare Worker/D1 vs Node server on free host | A Worker/D1 deployment offers durable shared SQL storage without managing a server; the same API can run locally on Node and SQLite. Free tier availability and deployment require account access. |
| Groups | Email invitations vs token link | A cryptographically random share link avoids an email API or spam. Only authenticated users with the token join. |
| Balances | Store totals vs recompute | Calculate from expenses, splits and settlements because editing/deleting an expense otherwise requires updating cached totals correctly. |

A user may join multiple groups through the memberships table. A group has expenses, expense splits, and settlements. An expense references its payer and split participants. A settlement references its sender and recipient. Member records do not disappear when money is owed; leaving/removing members is not implemented. Deletion and editing are limited to the expense creator or group owner, and deletion asks for confirmation.

## 4. Money and calculation logic
**Money representation.** Floats are convenient but can produce errors such as 0.1 + 0.2 not being exactly 0.3. Decimal strings or database decimal types are another option, but arithmetic in integer paisa is easier to check in JavaScript and SQLite. Parse a validated decimal string, multiply rupees by 100 and add the two decimal digits. Reject more than two decimal places, nonpositive totals and amounts beyond the limit.

**Equal split.** Divide integer paisa by the number of participants and take the floor. Distribute leftover paisa one at a time in a stable order of member IDs. PKR 100.00 = 10000 paisa, so shares are 33.34, 33.33 and 33.33, with no money missing. The rule is deterministic and differs by at most one paisa; it is not perfect across repeated bills because the same ID may receive the extra paisa, but it avoids silent rounding loss. Exact custom shares are validated server-side rather than merely in the UI.

**Balances.** Start everyone at zero. For each expense add the full amount to the payer and subtract each member's share. For a recorded payment from A to B, add the amount to A (their debt reduces) and subtract it from B (their credit reduces). Positive = owed money; negative = owes money. All balances must sum to zero.

**Settling with fewest payments.** Greedily matching the largest debtor and creditor works and takes at most n-1 transfers, but is not guaranteed to minimize the count. For a group of at most 12, search all subsets of nonzero balances to find the maximum number of disjoint subsets whose sums are zero. Each connected component of a payment graph must have zero net balance and needs at least k-1 edges for k members. Maximize components, then match debtors and creditors within each subset. This gives the true minimum number of transactions. Memoization keeps repeated subset searches small. For larger groups a greedy approximation would be faster, but the group size cap is an explicit trade-off.

Example: Ali pays 9000 and Sara pays 3000 for Ali, Sara, Usman; each share is 4000. Ali is +5000, Sara -1000, Usman -4000. No two nonzero balances cancel, so there is one component of three people; two payments are necessary. Usman pays Ali 4000 and Sara pays Ali 1000. Balances become zero.

## 5. AI strategy
The actual AI assistant is ChatGPT. The user supplied the complete rubric and asked for the assignment to be built. I would use AI to translate requirements into small modules, propose schema and UI, implement the money functions, generate tests and review their output. For student ownership, I need to check the worked examples manually, understand how the SQL membership checks function, review the proposed design tradeoffs and verify the live deployment. These are review tasks, not activities I claim to have performed independently.

Give AI the constraints for each module: paisa integers, group membership authorization, exact custom totals, same-origin requests, test cases and existing file names. Keep calculations independent of the UI so they can be tested directly. Use unit tests for pure logic and actual API tests for security and persistence. The AI log must record real AI assistance, failures and checks; do not invent prompt history.

## 6. Risks and mitigation
- Rounding or AI-generated calculation mistakes: store integers, assert split totals and zero balance, test exact known examples and minimum-payment edge cases.
- Unauthorized access: check membership on every group route, validate IDs and server-side amounts, bind session cookies to expiry. Hash passwords with PBKDF2 and salt, store only a session-token hash. This is coursework; public production use would need rate limits, verified email and recovery.
- Free-tier service limits or deployment errors: keep a dependency-free local option, schema migration and setup instructions. Do not claim a live URL until deployment succeeds.
- Malicious content: render user text using DOM textContent or escaping, no raw HTML from a form; parameterized SQL, request-size limit, same-origin writes.
- Someone deletes or changes a bill: only creator or owner may edit/delete, confirmation and recomputation. In a future version, add a full immutable audit trail and notifications.
- A member leaves with debt: do not allow leaving/deleting membership in MVP. Resolve outstanding balances before future removal.
- Shared demo accounts: use fictional data only. A fresh demo can be created to avoid people changing each other's example data.
- Submission deadline and tool policy: the stated deadline already passed when this request began. No backdating or invented student work. Free-tier code can run locally; the actual AI/hosting entitlement needs disclosure and instructor approval if required.
