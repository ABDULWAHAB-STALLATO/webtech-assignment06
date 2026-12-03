# Reflection — AI-assisted implementation draft

The project solves the assignment's shared expense problem by keeping a common group ledger rather than making people track balances in a WhatsApp chat. The most important design element is the integer-paisa calculation and exact debt settlement. The work was AI-assisted throughout: the user supplied the brief and asked ChatGPT to build it end to end. This reflection describes the actual development session rather than attributing its decisions or tests to the student.

## Plan versus actual
The original plan was written and committed before code. It proposed calculation tests, the data model, authentication, groups, expense entry, settlement, history and the UI. The implemented order followed that dependency chain. The exact settlement solver was used rather than a greedy-only approximation to match the assignment's minimum-payment requirement. A lightweight Node/SQLite local adapter and a D1-compatible server API removed the need for third-party packages. Chart and CSV export were included after the main tests passed; receipt OCR and email notifications were intentionally omitted.

This was one session after the assignment deadline, not three days. No dates or Git history were fabricated. The initial deployment/preview configuration failed because the server did not honor the preview port; the assistant changed the port handling and successfully opened the local UI.

## Where AI helped most
AI connected the assignment's written requirements to a testable data model, generated code, worked through the sign conventions and wrote tests. It also created the user interface and helped handle real issues seen during implementation. The most useful evidence is the automated test suite plus the browser check, not a claim that a polished screenshot proves correctness.

## Where AI was wrong or incomplete
There were real defects in the first pass: the client-side money preview could parse trailing whitespace incorrectly; quick repeated group submissions were possible; JSON write requirements were not applied consistently; the preview port was ignored. These were corrected and documented. AI-generated security code is still not a substitute for a production audit. The app lacks email verification, rate limiting, password recovery, member removal and a full audit trail. It uses a capped exact solver rather than claiming unbounded efficiency. The mobile CSS is responsive but the actual desktop browser inspection did not prove every phone layout, and CSV was not manually downloaded.

## What I would do differently
For student review, I need to derive the example balances by hand, read the SQL and auth routes, run the tests and explain why zero-sum subsets minimize transfer count. In a future assignment I would begin earlier, write my own initial approach, interact with AI through several smaller explicit prompts, record decisions as they happen, and verify mobile and live (not only local) behavior before submitting. I would use rate limiting, stronger production auth and an audit trail before allowing real financial or personal information. I would also verify the instructor accepts the actual tool and hosting plan rather than assume ChatGPT Work qualifies as a free-tier tool.
