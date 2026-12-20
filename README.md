# CampusLost

CampusLost is a campus lost-and-found board. When reports are scattered across group chats and front desks, students can miss a useful lead or share identifying details too widely. CampusLost puts reports in one searchable place and lets students share proof privately when arranging a return.

## Features and workflow

1. Register or sign in. Search titles and descriptions, or filter the board by report type, category, campus area, or status.
2. Post a lost or found item and manage it from **My reports**. Keep public descriptions general. You can edit an open report once pending claims are resolved. Its Lost or Found type is fixed after the first claim. Deleting an open report also removes its claims and the entry from claimants' **My claims**. Reserved and returned reports cannot be deleted.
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

The login endpoint allows up to 10 attempts per directly connected IP per one-minute fixed window after the CSRF check. It returns HTTP 429 with `Retry-After` before checking credentials when the limit is reached.

### API overview

All paths below are relative to `/api`. Report routes require sign-in. Writes require the CSRF header returned by the session endpoint.

| Method and path | Purpose |
| --- | --- |
| `GET /health` | Check MongoDB connectivity |
| `GET /auth/session` | Read session state and obtain a CSRF token |
| `POST /auth/register`, `/auth/login`, `/auth/logout` | Create an account, start a session, or end it |
| `GET /reports`, `POST /reports` | Search and filter reports, or create one |
| `GET /reports/:id`, `PATCH /reports/:id`, `DELETE /reports/:id` | View permitted claim details, edit an eligible report, or delete an owned open report and its claims |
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

I independently ran the full automated suite before the café regression was strengthened. All 26 tests passed (15 API, 4 calendar, and 7 matching), with zero failures or skips. I also verified the desktop and mobile browser workflows and the production build. The API suite checks that a completed return persists in MongoDB after reconnecting.

After the regression was strengthened, Codex ran all 27 tests (15 API, 4 calendar, and 8 matching) with zero failures or skips. The desktop and mobile browser workflows and the production build also passed in that run.

## Known limitations

- Campus affiliation is self-reported. The app has no campus SSO, email verification, or password reset.
- Login counters are held in memory per server process. They reset on restart, are not shared across instances, and count clients behind the same reverse proxy or NAT together. The server ignores forwarded IP headers. The limiter tracks up to 1,024 addresses per window and asks new addresses to retry if it reaches capacity.
- Concurrent ordinary edits use last-write-wins when they write the same fields. Claim and handoff transitions use conditional updates.
- The board has no pagination, uses the Asia/Kolkata campus calendar, and limits each report to 50 claims.
- Matching can miss similar items with different wording. Reports in the same category can match on area alone, including the broad **Other Campus Area** option, so review the reason before claiming.

## AI development experience

OpenAI Codex assisted with the original implementation and regression coverage. I later used the Frigga CodeZero (Code0) VS Code extension with Codex selected as its AI provider for three development reviews.

1. **Authentication and sessions.** I reviewed how the app limits sign-in attempts, hashes passwords, validates CSRF tokens, expires sessions, and sets HTTP-only cookies. CodeZero suggested tests for salt uniqueness, mismatched CSRF tokens, and session rotation. It also flagged shared proxy addresses and registration throttling as deployment considerations. All four existing authentication tests passed in my independent run. The suggestions remain follow-up work.
2. **MongoDB and claim authorization.** I checked who can read or act on a claim and how competing updates are handled. CodeZero reviewed claim privacy, cross-report authorization, conditional MongoDB updates, concurrent acceptance, and editing restrictions. It suggested checking the 50-claim limit and deletion confirmation messaging. The existing authorization, privacy, and concurrency tests passed in my independent run. The claim workflow stayed as implemented.
3. **Unicode-aware matching.** I reviewed normalization, Hindi and Telugu word handling, duplicate words, scoring, tie-breaking, and area-only suggestions. CodeZero spotted a composed `café` in the test candidate that could mask a normalization defect and recommended a decomposed-only candidate. All seven existing matching tests passed in my independent run. The follow-up regression now checks the decomposed-only title separately from duplicate-word scoring, with the same matching logic.
