# ShiftCover

[![CI](https://github.com/gnanendranakka04-arch/shiftcover/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/gnanendranakka04-arch/shiftcover/actions/workflows/ci.yml)

ShiftCover simulates break cover between carers. It works out which rooms each carer receives alerts for,
and it never drops a room someone still needs. It is a portfolio project. Every person, room and unit in it
is fictional. It sends no real alerts and uses no health data.

**Stack:** TypeScript (strict) · React Native with Expo Router and React Native Web · TanStack Query · Fastify 5 ·
Zod · Drizzle ORM · PostgreSQL 18 · Playwright · GitHub Actions. A step-by-step presenter script is in
[docs/DEMO.md](docs/DEMO.md), and the REST endpoints are in [docs/API.md](docs/API.md).

![Asha covering Ben, with the handover preview open](docs/screenshots/02-asha-covering-preview-desktop.png)

## The problem

Asha normally receives alerts for rooms **12 and 14**. Ben normally covers **14 and 16**. Ben goes on a break
and asks Asha to cover both of his rooms.

| Moment | Asha's rooms | Why |
| --- | --- | --- |
| Before the break | 12, 14 | Regular rooms |
| During cover | 12, **14**, 16 | 12 regular · 14 regular *and* covering for Ben, listed once · 16 covering for Ben |
| After Ben confirms he is back | 12, 14 | Only 16 goes back. Asha keeps 14 because it is her own room. |

There are two easy mistakes:

- **Subtract both borrowed rooms.** Asha loses room 14, which is one of her own regular rooms.
- **Restore a saved copy of Asha's old list.** Asha loses anything that changed during the break. A shift lead may
  have given her room 16 permanently, or a second colleague may still need her to cover 16.

ShiftCover does neither. It never stores "Asha's list". Every time, it computes the list from the reasons that apply
now: her current regular rooms, plus every cover period that is active or waiting for the return to be confirmed.
Ending a cover period removes one reason. A room leaves the list only when no reason for it remains. The screen
says each reason in plain words.

## 90-second walkthrough

1. `npm run dev` and open <http://localhost:8081>. Click **Continue as Ben**.
2. Open a **second browser tab** at the same address. Click **Continue as Asha**. Each tab keeps its own sign-in.
3. **Ben:** choose Asha, keep rooms 14 and 16 ticked, then **Send request**.
4. **Asha:** the request appears within about 5 seconds. You do not need to reload. Click **Accept cover**. Her list
   is now 12, 14, 16. Room 14 appears once, with two reasons: "Your regular room" and "Covering for Ben".
5. **Asha:** click **Prepare handover**. The read-only preview shows **Keep 12, 14** and **Give back 16**. Click
   **Ask Ben to take rooms back**. The cover stays active, so Asha still has room 16.
6. **Ben:** the same preview appears from his side. Click **Confirm I am back**. Asha's list drops to 12, 14.
7. Refresh either tab. The result stays. Try **Check a room** with 16 and 14 to see the reason in words.
8. Optional: click **Continue as Dana** (shift lead) in a third tab to edit regular rooms and read the history.
   If Dana changes Asha's rooms after the preview, Ben's confirmation is refused and he sees a refreshed preview.

| Ben confirms on a phone | Lead changed rooms after the preview | Lead history | Telugu handover |
| --- | --- | --- | --- |
| ![Ben's confirmation](docs/screenshots/03-ben-confirm-phone.png) | ![Stale preview refused](docs/screenshots/04-ben-stale-preview-phone.png) | ![Lead view](docs/screenshots/05-lead-history-desktop.png) | ![Telugu](docs/screenshots/06-asha-preview-telugu-phone.png) |

`npm run screenshots` regenerates these screenshots from the running app.

## Run it from a fresh checkout

You need **Node.js 24 LTS** (24.12 or later; see `.nvmrc`), npm 11 and **Docker** with Compose. If you would rather not
use Docker, see [Using your own PostgreSQL](#using-your-own-postgresql).

```powershell
npm ci
copy .env.example .env          # macOS/Linux: cp .env.example .env
npm run db:up                   # PostgreSQL 18 on 127.0.0.1:5433, waits for the health check
npm run db:migrate
npm run db:seed
npm run dev                     # API on http://127.0.0.1:4000, web app on http://localhost:8081
```

The commands are the same in Windows PowerShell, macOS and Linux. Only the `copy`/`cp` line differs.

### After restarting your computer

Start Docker Desktop, then run:

```powershell
npm run db:up
npm run dev
```

Your data is kept in the Docker volume `shiftcover-pg`. Run `npm run db:seed` whenever you want the demo back at
its starting point, or ask Dana to click **Reset demo data**.

### Demo identities

All identities are fictional. Demo sign-in only works when `DEMO_SIGN_IN=true` and `NODE_ENV` is not `production`.

| Identity | Unit | Role | Regular rooms |
| --- | --- | --- | --- |
| Ben | North Unit | Carer | 14, 16 |
| Asha | North Unit | Carer | 12, 14 |
| Cara | North Unit | Carer | 16, 18 |
| Dana | North Unit | Shift lead | none |
| Eli | South Unit | Carer | 12, 14 |
| Faye | South Unit | Shift lead | none |

South Unit uses the same room numbers on purpose. It shows that no data crosses units.

### Using your own PostgreSQL

Point `DATABASE_URL` in `.env` at an empty database you own. Point `TEST_DATABASE_URL` at a different
database whose name ends in `_test`. The test helpers refuse any other name, and they create that database if it
is missing. Then skip `npm run db:up`.

### On a phone (Expo Go)

This has not been tested on a real device or an emulator. See [Verification](#verification).

1. Put the phone and the computer on the same trusted Wi-Fi network.
2. In `.env`, set `API_HOST=0.0.0.0` so the phone can reach the API. This exposes the API on your local network
   only. Do not do this on public Wi-Fi.
3. Run `npm run dev:api`. In a second terminal, run `npm run start -w @shiftcover/client`, then scan the QR code
   with Expo Go.
4. The app finds the API at `http://<your computer's LAN address>:4000`, using the address Metro reports. If that
   fails, create `apps/client/.env.local` with `EXPO_PUBLIC_API_URL=http://192.168.x.y:4000` and restart Metro.
   You may need to allow Node.js through your firewall.

## Commands

| Command | What it does |
| --- | --- |
| `npm run db:up` / `db:down` | Starts or stops the Compose PostgreSQL. `down` keeps the data volume. |
| `npm run db:migrate` | Applies the SQL migrations in `apps/api/drizzle` to `DATABASE_URL`. |
| `npm run db:seed` | Resets `DATABASE_URL` to the demo data. Repeatable. |
| `npm run db:generate` | Generates a new migration after you change `apps/api/src/db/schema.ts`. |
| `npm run dev` | Runs the API (watch mode) and the Expo web dev server together. |
| `npm run lint` | ESLint with typescript-eslint and the React Hooks rules. Fails on any warning. |
| `npm run typecheck` | Strict `tsc --noEmit` in every workspace. |
| `npm run test:domain` | The starter's coverage tests, unchanged, plus new preview tests. |
| `npm run test:client` | Translation catalogue checks. |
| `npm run test:api` | API integration tests against real PostgreSQL (`TEST_DATABASE_URL`). |
| `npm run test:e2e` | Playwright tests. Builds the production web bundle and runs it against a real API on the test database. |
| `npm run build:web` | Production web build into `apps/client/dist`. |
| `npm run check:native` | Exports the Android and iOS JavaScript bundles (Hermes). This proves the bundles build. It does not prove the app runs on a device. |
| `npm run verify` | Runs everything above except screenshots, in order. Exits non-zero on the first failure. |
| `npm run screenshots` | Regenerates `docs/screenshots`. |

Before the first browser test run, run `npx playwright install chromium` in `e2e/`. Tests never touch the
development database: they use `TEST_DATABASE_URL`, and the helpers refuse to run unless that name ends in `_test`.

## Architecture

```mermaid
flowchart LR
  subgraph Client["apps/client · Expo Router + React Native Web"]
    UI[Screens: Ben/Asha carer view, Dana lead view]
    Q[TanStack Query: polls every 5 s, refetches on focus and after changes]
  end
  subgraph API["apps/api · Fastify + Zod + Drizzle"]
    R[REST routes and session auth]
    T[One transaction per change: row locks, recheck, write, audit, idempotency record]
  end
  D[(PostgreSQL 18: constraints, migrations)]
  P[[packages/domain: roomsAfterHandover, previews, shared types]]
  UI --> Q -->|HTTPS JSON + Bearer token + Idempotency-Key| R --> T --> D
  P -.used by.-> T
  P -.types.-> Q
```

- **`packages/domain`** holds the pure rule `roomsAfterHandover(regular, covers, confirmedId)`, kept exactly as in
  the starter. It also has helpers that add reasons and build the Keep / Give back preview. The server runs this
  code. The client only displays what the server returns.
- **`apps/api`** is Fastify 5 with Zod schemas, a REST API, and Drizzle on `pg` with SQL migrations
  ([API reference](docs/API.md)). It runs TypeScript directly on Node 24, with no build step.
- **`apps/client`** is one Expo Router app for web, Android and iOS.

### Data model (PostgreSQL)

`units`, `staff`, `rooms`, `regular_assignments`, `cover_periods`, `cover_rooms`, `audit_events`,
`idempotency_keys`, `sessions`. The database enforces the rules as well as the code:

- **Composite foreign keys** `(staff_id, unit_id)` and `(unit_id, room)` mean an assignment, cover period or
  audit entry can only use staff and rooms from the same unit.
- **A status check constraint** requires each status to carry exactly the right timestamps, so `ended` always has
  `ended_at`.
- **A partial unique index** allows one open request per carer.
- **A partial unique index** on `(cover_id, event)` means each transition, for example `cover.return_confirmed`,
  can be recorded only once per period. This backs up the idempotency logic.

### How competing writes are handled

The API uses PostgreSQL's default READ COMMITTED isolation with explicit row locks:

1. Every change that can alter what a carer receives first takes `SELECT … FOR NO KEY UPDATE` on that carer's
   `staff` row. That covers accept, return request, confirmation and a lead's edit. It then locks the
   `cover_periods` row. Locks are always taken in staff-ID order, then cover rows, which avoids deadlocks.
2. After it holds the locks, the transaction **re-reads** the regular rooms and every active or return-pending cover,
   and recomputes the preview version. If the version differs from the one the user saw, it rolls back with
   `409 STALE_PREVIEW` and a fresh preview. The cover stays active.
3. The state change, the audit entry and the stored idempotent response commit together or not at all.

```mermaid
sequenceDiagram
  participant Ben as Ben's app
  participant API
  participant DB as PostgreSQL
  Ben->>API: POST /covers/:id/confirm-return<br/>previewVersion + Idempotency-Key
  API->>DB: BEGIN
  API->>DB: INSERT idempotency key (a duplicate waits, then replays)
  API->>DB: lock Ben's and Asha's staff rows, then the cover row
  API->>DB: re-read Asha's regular rooms and open covers
  alt preview version changed (a lead edited Asha's rooms)
    API->>DB: ROLLBACK (cover stays active)
    API-->>Ben: 409 STALE_PREVIEW + fresh preview
  else version matches
    API->>DB: cover → ended, audit row, stored response
    API->>DB: COMMIT
    API-->>Ben: 200 Asha keeps 12, 14 · gives back 16
  end
```

Two requests for the same carer therefore run one after the other, and the second sees the first one's result.
Two confirmations with the **same** key: the second waits on the idempotency primary key, then replays the first
answer. Two with **different** keys: the second finds the period already ended and gets `409 ALREADY_DONE`.

`FOR NO KEY UPDATE` is used rather than `FOR UPDATE` on purpose. Inserting an idempotency or audit row takes a
`KEY SHARE` lock on the staff row through its foreign key, and `FOR UPDATE` conflicts with that lock. With
`FOR UPDATE`, two concurrent confirmations deadlocked. The integration tests found this.

## Design choices

- **Compute, don't store.** Coverage is a union of current reasons. That makes the room-14 overlap, new regular
  rooms and overlapping breaks correct without special cases. The 2,048-case generated test checks the rule against
  an independent per-room check.
- **The preview is a promise with a version.** The handover preview carries a fingerprint of the inputs it was
  computed from: regular rooms, the covers being given and their rooms, and the period ending. The confirmation must
  present the same fingerprint. A lead's edit in between makes the server refuse the confirmation and show a
  refreshed preview, so nobody confirms something they did not see.
- **Only the returning colleague can end cover.** Asha can ask, but only Ben's confirmation ends it. Nothing times
  out.
- **Nobody covers while on a break, and nobody goes on a break while covering.** Both are checked under the same
  row locks when a request is created and again when it is accepted. Otherwise Ben could agree to cover Cara while his
  own request was waiting, then go on his break with Cara's rooms still depending on him.
- **No silent offline queue.** Changes are never queued while offline. The app says "Nothing was sent". After a lost
  response, it re-reads the period from the server before saying anything succeeded. Retries reuse the same
  idempotency key, so a retry cannot apply the same change twice.
- **Polling, documented.** Active screens refetch every **5 seconds**, when the window regains focus, and right after
  each change. A screen that has not refreshed for 15 seconds says so. This is not push delivery and makes no
  real-time guarantee.
- **Sessions in the database.** Tokens are random, stored only as SHA-256 hashes, expire, can be revoked, and survive
  an API restart. Web keeps the token in `sessionStorage`, so two tabs can be two people. Native uses the device
  keychain through `expo-secure-store`.
- **Accessibility.** The app has 48-pixel targets, a visible focus ring, labelled inputs, and radio and checkbox roles
  with `aria-checked`. Every status starts with a symbol and is written in words, so it never depends on colour.
  The language switch is a radio group, and the page's lang attribute follows it, so screen readers use a Telugu
  voice for Telugu. It works with the keyboard alone; a browser test checks this. Times use the 24-hour clock.
- **English and Telugu.** The handover flow has a small translation catalogue, `apps/client/src/i18n/catalog.ts`.
  Missing strings fall back to English. Tests check that every Telugu string uses the same placeholders as the
  English one, and that no Telugu case ending is fused onto a name or time written in Latin letters. The welcome and
  lead screens are English only, and they say so when Telugu is chosen. **The Telugu wording was drafted with an AI assistant and has not been reviewed by a native speaker.**

### The most important tradeoff

The main choice was **short polling instead of a push channel** (WebSockets or server-sent events). Polling needs no
extra infrastructure, works the same on web and native, and is easy to reason about. The cost is up to about 5 seconds
of delay and steady background requests. The delay was acceptable because **correctness does not depend on
freshness**. A stale screen can never end cover by mistake: the server recomputes inside the transaction and refuses a
stale preview. A push channel would make screens feel faster but would not make them more correct.

### A usability test I would run

Five to eight people who have done shift or care work would each do three tasks, thinking aloud: ask for cover,
accept and hand back, and hand back after a lead has quietly changed an assignment. For each task I would record
whether they finished it, any wrong room handed back, how long it took, and whether they could explain in their own
words why room 14 stayed. I would run one round in Telugu with native speakers, after the wording has been reviewed.
These results do not exist yet. This is a plan.

## Verification

To reproduce these results, run `npm run verify`. They were recorded on the author's Windows 11 machine (Node 24.14.1,
Docker PostgreSQL 18.7) on 2026-12-13. The same command also passed in a clean copy of the repository files, set up
from this README with its own empty databases.

| Check | Result |
| --- | --- |
| Starter tests, unchanged (`coverage.test.mjs`) | 7 / 7 pass |
| New domain tests (`explain.test.mjs`, including another 2,048 generated cases) | 7 / 7 pass |
| Client translation tests | 5 / 5 pass |
| API integration tests on real PostgreSQL: auth, unit isolation, workflow, idempotency, two concurrent requests, stale preview, forced rollback, restart | 37 / 37 pass |
| Playwright on the production web build, real API and database, separate browser contexts for Ben, Asha and Dana | 6 / 6 pass |
| ESLint, strict TypeScript in every workspace, production web build | pass |
| Android and iOS JavaScript export (`expo export`) | pass |
| Emulator or simulator run | **not done** |
| Real device run | **not done** |
| GitHub Actions run on `ubuntu-latest` ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)): clean install, PostgreSQL service, migrations and seed, every check above except device runs | **pass**: [CI #1](https://github.com/gnanendranakka04-arch/shiftcover/actions/runs/49129257630) on commit `cb42e18`, 2026-12-13, 3 min 56 s |

## Known limitations

- Demo sign-in only. There are no real accounts or passwords, so this must not be deployed.
- Updates arrive by polling, not push. The alerts are simulated and nothing is delivered.
- A carer cannot withdraw a cover request. The colleague has to decline it.
- The welcome screen, the lead screen and server error messages are English only. The Telugu wording needs review
  by a native speaker.
- The native apps have only been bundled. They have not been run on an emulator or a device.
- Tested with a single API instance. The locking design does not depend on that, but it is not load-tested.
- Audit and idempotency rows are never pruned. A real system would need a retention policy.
- `npm audit` reports no vulnerabilities, thanks to two npm `overrides` in the root `package.json`. The latest
  drizzle-kit still depends on `@esbuild-kit/core-utils`, which pins esbuild 0.18 (GHSA-67mh-4wv8-2f99), and the latest
  `@expo/fingerprint` pins minimatch 10 (GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4). The overrides move those two
  build-time dependencies to esbuild 0.25 and minimatch 11, which keep the APIs they use. `drizzle-kit generate`, an
  Expo fingerprint and `npm run verify` all pass with them. Remove the overrides once those tools update. The
  alternative, `npm audit fix --force`, would downgrade drizzle-kit and Expo by several major versions.

## AI assistance

This project was built with substantial help from an AI coding assistant, Anthropic's Claude Code, working from a
written brief. The brief included the starter `roomsAfterHandover` function and its tests, which are kept unchanged.
The assistant wrote most of the code, tests and this README, and ran the commands in [Verification](#verification).
The author directed the work and is responsible for reviewing it.
