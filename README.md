# CampusLost

CampusLost is a campus lost-and-found board. When reports are scattered across group chats and front desks, students can miss a useful lead or share identifying details too widely. CampusLost puts reports in one searchable place and lets students share proof privately when arranging a return.

## Features and workflow

1. Register or sign in. Search titles and descriptions, or filter the board by report type, category, campus area, or status.
2. Post a lost or found item and manage it from **My reports**. Keep public descriptions general. You can edit an open report once pending claims are resolved. Its Lost or Found type is fixed after the first claim.
3. Open another student's report to see possible matches or submit a private claim with a distinguishing detail and a suggested handoff location. Follow it under **My claims**.
4. The report owner can decline a pending claim or accept one to reserve the item. After meeting at a staffed campus desk, the owner confirms the return. If the handoff falls through, the owner can reopen the report.

Possible matches compare open reports of opposite types in the same category. Shared title words and campus area contribute to the score. The app shows why an item matched. The owner decides how to handle each claim.

## Architecture

React and Vite serve the interface. Node.js and Express provide the JSON API, with Mongoose for MongoDB. The test suite uses the Node test runner, disposable MongoDB instances, and Playwright.

```mermaid
flowchart LR
    A["React browser client"] -->|"/api requests"| B["Express on Node.js"]
    B -->|"Mongoose"| C[("MongoDB")]
```

In development, Vite proxies `/api/` requests to Express. In production, Express serves both the built frontend and the API on the same origin.

| Path | Purpose |
| --- | --- |
| [client/](client/) | Report board, forms, report details, and local React state for sessions, filters, and dialogs |
| [server/](server/) | Express routes, validation, authentication, database models, seeding, and match ranking |
| [shared/](shared/) | Report enums and the Asia/Kolkata date helper |
| [test/](test/) | API integration, calendar and ranking unit tests, and browser workflows |
| [docs/images/](docs/images/) | Screenshots captured with fictional demo records |

MongoDB stores `users` with normalized emails and salted scrypt password hashes, `sessions` with token digests and a TTL expiry index, and `reports` with item details and up to 50 embedded claims each. Embedding claims allows one conditional document update to accept a claim and reserve its report together.

The browser receives an HTTP-only, SameSite session cookie. Write requests must also supply a CSRF token, and the server checks the browser origin when provided. The API derives identity from the session and checks ownership and report state before allowing updates. Report lists and matches contain public report fields. On report details, the owner sees all claims and each claimant sees only their own.

### API overview

All paths below are relative to `/api`. Report routes require sign-in. Writes require the CSRF header returned by the session endpoint.

| Method and path | Purpose |
| --- | --- |
| `GET /health` | Check MongoDB connectivity |
| `GET /auth/session` | Read session state and obtain a CSRF token |
| `POST /auth/register`, `/auth/login`, `/auth/logout` | Create an account, start a session, or end it |
| `GET /reports`, `POST /reports` | Search and filter reports, or create one |
| `GET /reports/:id`, `PATCH /reports/:id`, `DELETE /reports/:id` | View a report with permitted claims, edit it, or delete it |
| `GET /reports/:id/matches` | Get ranked suggestions with explanations |
| `POST /reports/:id/claims` | Send a private claim with the report type seen by the claimant |
| `PATCH /reports/:id/claims/:claimId` | Accept or decline a pending claim as the report owner |
| `PATCH /reports/:id/status` | Reopen or mark returned using the accepted claim ID |

## Run locally

You need Node.js 22.11 or later, npm, and a running MongoDB instance. From the repository root in PowerShell:

```powershell
npm.cmd ci
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

[The environment example](.env.example) uses `mongodb://127.0.0.1:27018/campuslost`. Set `MONGODB_URI` in `.env` if your server uses another host or port, such as 27017. The application selects the `campuslost` database.

```powershell
npm.cmd run dev
```

Open [the development app](http://127.0.0.1:5180). The API listens on port 4010. For the production build, stop the development server first to free that port:

```powershell
npm.cmd run build
npm.cmd start
```

Open [the production app](http://127.0.0.1:4010). For HTTPS behind a same-origin reverse proxy, use `SECURE_COOKIES=true` and preserve the browser-facing Host header.

### Optional demo data

Run `npm.cmd run seed` to create two fictional accounts and nine reports in the local database. Both accounts use the local fixture password `CampusDemo!28`.

| Student | Email |
| --- | --- |
| Maya Patel | `maya@campuslost.example` |
| Jordan Lee | `jordan@campuslost.example` |

Use separate browser profiles. As Maya, open **Black wireless headphones**, inspect the suggested match, then choose **This is mine** and submit a claim. As Jordan, open the report from **My reports**, accept the claim, and confirm the return after the simulated handoff. Use the seed only for local demos.

## Screenshots

The screenshots use fictional demo data.

![Desktop campus board with search, filters, and report cards](docs/images/campus-board.png)

![Mobile campus board with navigation, filters, and a report card](docs/images/campus-mobile.png)

[View the match explanation screenshot](docs/images/campus-matches.png)

## Testing

```powershell
npm.cmd test
npm.cmd run test:ui
npm.cmd run build
```

API and browser tests start disposable MongoDB instances with their own ports and data directories. The first run may download a test binary. To use an existing compatible binary, set `MONGOMS_SYSTEM_BINARY` to its executable path. The browser suite uses Microsoft Edge by default. To use Playwright Chromium, run `npx.cmd playwright install chromium` and set `$env:CAMPUSLOST_BROWSER = 'chromium'`.

I independently ran the full test suite, browser workflows, and production build on Windows. All 18 tests passed (9 API, 4 calendar, and 5 matching), with zero failures, cancellations, or skips. Desktop and mobile workflows passed without unexpected browser errors. API tests also verified that a completed return stays in MongoDB after reconnecting.

## Known limitations

Campus affiliation is self-reported. There is no campus SSO, email verification, password reset, or login throttling. The board has no pagination, uses the Asia/Kolkata campus calendar, and limits each report to 50 claims. Matching uses title words and campus area, so similar items with different wording can be missed.

## AI development experience

OpenAI Codex assisted with code review, implementation, and regression testing. I independently reran the automated suite, browser workflows, and production build. These five review activities summarize the changes and what I verified.

| Activity | What the review identified | Decision and result | Independent check |
| --- | --- | --- | --- |
| Claim privacy and authorization | The access rules were in place, but coverage for unauthorized decline and response fields was incomplete. | Kept the authorization checks and added tests for distinct claimant views and public fields. | Ran the API and browser suites to verify that claim details stay with the report owner and the relevant claimant. |
| Concurrent claims and handoffs | Simultaneous reopen and return requests and duplicate submissions needed regression coverage. | Kept atomic MongoDB updates and checked the final stored states for competing requests. | Ran the API suite to verify one success and one conflict for competing writes. |
| Campus timezone and date validation | A form left open across Kolkata midnight could retain yesterday's date limit. | Refreshed the limit on window focus and preserved the selected date. | Ran the calendar and browser suites to verify the New Year rollover, leap years, and preservation of the entered date. |
| Report editing consistency | Changing Lost to Found, or the reverse, could change the meaning of an existing claim. | Blocked edits with pending claims, locked type after the first claim, and checked the observed type on new submissions. | Ran the API and browser suites to verify stale-form rejection and that other edits work after pending claims are resolved. |
| Unicode-aware matching | Dropped combining marks could break Hindi and Telugu word matches or explanations. | Preserved marks within words and kept the existing scoring and tie-breaking. | Ran the matching tests and verified the complete Hindi match explanation in the browser. |
