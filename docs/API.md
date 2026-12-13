# ShiftCover API reference

Base URL in development: `http://127.0.0.1:4000`. JSON in, JSON out.

**Authentication.** Every route except `/health` and the two demo sign-in routes needs
`Authorization: Bearer <token>`. The token comes from demo sign-in. The server stores only a
SHA-256 hash of it, with an expiry (12 hours by default) and a revocation time. Identity, role and unit
always come from the session. A request body can never name the acting user.

**Changes are idempotent.** Every `POST`/`PUT` that changes cover or assignments needs an
`Idempotency-Key` header (8–128 characters: letters, digits, `-`, `_`). The client makes one key per
user action and reuses it when it retries. If the same request arrives again, the server returns the stored
response with `Idempotent-Replayed: true` and runs nothing. If the same key arrives with a different request,
the server answers `422 IDEMPOTENCY_KEY_REUSED`.

**Errors** look like `{ "error": { "code": "...", "message": "...", "preview"?: {...}, "cover"?: {...} } }`.

| Status | Code | Meaning |
| --- | --- | --- |
| 400 | `BAD_REQUEST` | Malformed input. The body failed Zod validation. |
| 401 | `UNAUTHENTICATED` | The token is missing, unknown, expired or revoked. |
| 403 | `FORBIDDEN` | Signed in, but this action belongs to someone else or needs a different role. |
| 404 | `NOT_FOUND` / `DEMO_DISABLED` | The item does not exist **in your unit**. Other units' IDs look the same as missing ones. |
| 409 | `INVALID_TRANSITION` | The action is not allowed in the current state. |
| 409 | `ALREADY_DONE` | The action already happened, for example a second confirmation. |
| 409 | `STALE_PREVIEW` | The assignments changed since the preview. The response includes a fresh `preview`. Nothing was changed. |
| 422 | `IDEMPOTENCY_KEY_REUSED` | The same key was sent with a different request. |
| 500 | `INTERNAL` | Unexpected failure. The transaction was rolled back. |

## Routes

| Method and path | Who | What it does |
| --- | --- | --- |
| `GET /health` | anyone | Checks the database connection. Returns 503 if the database is unreachable. |
| `GET /auth/demo-identities` | anyone, demo mode | Lists the seeded fictional identities. |
| `POST /auth/demo-sign-in` `{ staffId }` | anyone, demo mode | Creates a session for a known demo identity. Off when `NODE_ENV=production`. |
| `POST /auth/sign-out` | signed in | Revokes the current session. |
| `GET /me` | signed in | Returns who you are, your role and your unit. |
| `GET /me/dashboard` | carer | Your rooms with reasons, colleagues, incoming requests, the cover you are giving and your latest request. Read from one consistent snapshot. |
| `GET /rooms/:room/check` | signed in | Says whether you would get a simulated alert for this room and why. Uses current server data. |
| `POST /covers` `{ covererId, rooms }` | carer | Asks a colleague in your unit to cover some of your regular rooms. |
| `GET /covers/:coverId` | same unit | Returns one cover period. The client uses it to check the result after a lost response. |
| `POST /covers/:coverId/accept` | the colleague who was asked | Starts temporary cover. Regular assignments are not touched. Returns `409 INVALID_TRANSITION` if the coverer is on a break, or if the requester has started covering someone else since asking. |
| `POST /covers/:coverId/decline` | the colleague who was asked | Declines. No coverage is granted. |
| `GET /covers/:coverId/handover-preview` | the two colleagues, or the lead | Read-only preview of what the coverer keeps and gives back if this period ends, with a server `version`. |
| `POST /covers/:coverId/request-return` `{ previewVersion }` | the coverer | Asks the colleague to take the rooms back. Cover stays active. |
| `POST /covers/:coverId/confirm-return` `{ previewVersion }` | the returning colleague only | Ends the period if the preview is still current. Otherwise returns `409 STALE_PREVIEW` with a fresh preview. |
| `GET /lead/overview` | lead | Each carer's regular rooms and computed alert rooms, plus open cover. |
| `PUT /lead/staff/:staffId/regular-rooms` `{ rooms }` | lead | Replaces one carer's regular rooms in your unit. |
| `GET /lead/audit?limit=50` | lead | The audit history for your unit, newest first. |
| `POST /demo/reset` | lead, demo mode | Restores the seeded demo data. |

## Cover period states

```
requested ──accept──▶ active ──request-return──▶ return_pending ──confirm-return──▶ ended
    │
    └──decline──▶ declined
```

The coverer gets alerts for the covered rooms while the period is `active` or `return_pending`.
Nothing ends a period automatically: timeouts, network failures and restarts all leave it active.
