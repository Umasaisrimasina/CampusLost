# CampusLost

CampusLost is a campus lost-and-found board. Students can publish general descriptions of lost or found items, compare possible matches, and arrange a return using private claims.

## What students can do

- Create an account, sign in, and sign out. Student names appear on the board.
- Search report titles and descriptions. Filter by type, category, campus area, or status. Use **My reports** and **My claims** to follow your activity.
- Publish, edit, or delete an open report you own. Keep contact information and unique identifying details out of the report.
- Claim another student's open report with a distinguishing detail and a suggested handoff location. The claim author and report owner can see that claim.
- Decline a pending claim or accept one to reserve the report. After meeting, the owner confirms the return or reopens the report if the handoff falls through.
- See possible matches on an open report. The list explains shared title words and campus area for open reports of the opposite type in the same category.

## Stack and architecture

| Layer | Technology and responsibility |
| --- | --- |
| Browser | React with Vite. Local state manages sessions, board filters, forms, and dialogs. |
| HTTP | Express on Node.js. Same-origin JSON API with input validation and explicit response fields. |
| Storage | MongoDB with Mongoose. The `campuslost` database stores users, expiring sessions, and reports with up to 50 embedded claims each. |
| Tests | Node test runner, a disposable MongoDB instance, and Playwright. |

In development, Vite forwards paths beginning with `/api/` to Express. A production build is served by Express on the same origin as the API. The server resolves the signed-in student from an HTTP-only session cookie and checks a CSRF nonce on state-changing requests. Passwords are salted and hashed with scrypt. Report and claim mutations include ownership and state conditions in the same MongoDB update. List responses carry public fields. Detail responses include the claims the requester is allowed to read.

## Setup on Windows

Prerequisites are Node.js 22.11 or later, npm, and a running MongoDB instance. The example URI points to local port 27018. If your MongoDB listens on 27017, edit the port in `.env`. The application always selects the dedicated `campuslost` database.

Run these commands in PowerShell from the repository root.

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm.cmd ci
npm.cmd run seed
npm.cmd run dev
```

The seed is optional and can be rerun. It creates two fictional students and nine example reports. Skip seeding on any externally accessible deployment.

## Run the application

Open [CampusLost in development](http://127.0.0.1:5180). Express listens on port 4010. Run the [health check](http://127.0.0.1:5180/api/health) to check the proxy and database connection.

| Demo student | Email | Local demo password |
| --- | --- | --- |
| Maya Patel | maya@campuslost.example | CampusDemo!28 |
| Jordan Lee | jordan@campuslost.example | CampusDemo!28 |

Try opening **Black wireless headphones** as Maya and submitting a claim. Sign in as Jordan in another browser profile, open it through **My reports**, and accept the claim. After the simulated handoff, confirm the return. Use separate browser profiles because tabs in a profile share the session cookie.

To run the production build, stop the development processes first so port 4010 is available.

```powershell
npm.cmd run build
npm.cmd start
```

Open [the production build](http://127.0.0.1:4010). For HTTPS behind a same-origin reverse proxy, set `SECURE_COOKIES=true` in `.env` and preserve the browser-facing Host header. Keep `.env` out of Git.

## Screenshots

Both views use fictional demo records.

![CampusLost desktop board with report search, filters and example items](docs/images/campus-board.png)

![CampusLost mobile board, showing responsive navigation, filters and the first report](docs/images/campus-mobile.png)

![CampusLost showing a possible match and the title and location evidence for it](docs/images/campus-matches.png)

## Run the tests

```powershell
npm.cmd test
npm.cmd run test:ui
```

The first API or browser test downloads a MongoDB test binary to the local cache. Set `MONGOMS_SYSTEM_BINARY` to the path to a compatible installed `mongod` executable if needed. In both cases, the tests launch a disposable instance with its own port and data directory.

The API suite exercises registration, session cookies, CSRF, validation, report CRUD, permissions, private claims, concurrent acceptance, and data persistence after reconnecting. Unit tests cover the campus calendar and match ranking. The browser suite uses Microsoft Edge by default and exercises student workflows and responsive layout. To use Playwright Chromium, run `npx.cmd playwright install chromium` and set `$env:CAMPUSLOST_BROWSER = 'chromium'` before running the browser suite.

## Limitations

- Registration is self-reported. CampusLost has no campus SSO, email verification, password reset, or login throttling.
- The campus calendar uses Asia/Kolkata. The app is designed for a small campus board and does not paginate results.
- Claims are limited to 50 per report over its lifetime. There are no notifications, messages, uploads, or location maps.
- A possible match is a suggestion. Agree on a staffed campus desk for handoff and keep contact information and identifying details off the board.

## AI development experience

OpenAI Codex assisted with implementation, testing, and documentation. The assessment also requires 3–5 activities performed with the Frigga Code0 extension by the applicant. The applicant's Code0 evidence is pending. Update this section with each genuine activity, the independent check performed, and the observed result before submission.
