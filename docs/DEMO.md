# Demonstration guide

A script for showing ShiftCover to someone else, live. Every person, room and unit is fictional, and no alert is
ever delivered.

## Before you start (about 2 minutes)

1. Start Docker Desktop, then in the repository folder run `npm run db:up` and `npm run dev`.
2. Run `npm run db:seed` so the demo starts from the seeded rooms with an empty history.
3. Open <http://localhost:8081> in **two browser windows side by side**. Each tab keeps its own sign-in, so the left
   window can be Ben and the right window Asha. Keep a third tab ready for Dana, the shift lead.
4. Zoom the browser to 110–125 % if you are sharing your screen.

Screens refresh every 5 seconds, when the window regains focus, and right after each action. Wait a moment before
pointing at the other window. This is polling, not push delivery.

## The 90-second story

| Step | Window | Do this | Point out |
| --- | --- | --- | --- |
| 1 | Left | **Continue as Ben** | Ben's regular rooms are 14 and 16. |
| 2 | Right | **Continue as Asha** | Asha's regular rooms are 12 and 14. Room 14 is shared. |
| 3 | Left | Choose Asha, keep 14 and 16 ticked, **Send request** | A request alone changes nobody's rooms. |
| 4 | Right | **Accept cover** | Asha now has 12, 14 and 16. Room 14 appears **once**, with two reasons in words: "Your regular room" and "Covering for Ben". |
| 5 | Left | Nothing | Ben's screen says who also receives alerts for his rooms during the break. |
| 6 | Right | **Prepare handover** | A read-only preview: **Keep** 12 and 14, **Give back** 16. Room 14 stays because it is Asha's own room. |
| 7 | Right | **Ask Ben to take rooms back** | Cover is still active. Asha keeps room 16 until Ben confirms. |
| 8 | Either | Refresh the page | Nothing is lost. The state lives in PostgreSQL, not in the browser. |
| 9 | Left | **Confirm I am back** | Asha's list drops to 12 and 14 without a reload. Only room 16 left. |
| 10 | Right | **Check a room**: 14, then 16 | The server explains each answer from the data as it is now. |

The two easy mistakes this avoids: subtracting both of Ben's rooms (Asha would lose her own room 14), or restoring a
saved copy of Asha's old list (any change made during the break would be lost). ShiftCover computes each list from
the reasons that apply now.

## Optional scenarios (about a minute each)

### Two breaks overlap

1. Ben asks Asha for 14 and 16; Asha accepts.
2. In a third tab, **Continue as Cara**. Cara asks Asha for 16 and 18; Asha accepts.
3. Asha prepares the handover for Ben. **Give back** is empty: 14 is her own room, and 16 is still needed for Cara.
4. Ben confirms. Asha keeps 12, 14, 16 and 18. Room 16 now shows one reason: "Covering for Cara".

### A lead changes the rooms after the preview

1. Run the 90-second story up to step 7, so Ben sees the preview.
2. In a third tab, **Continue as Dana**. Tick room 16 for Asha and click **Save Asha's rooms**.
3. Ben clicks **Confirm I am back**. The server refuses with a warning and shows a refreshed preview, in which room 16
   stays as Asha's regular room. Cover is still active.
4. Ben confirms again. The message says Asha keeps every room for another reason.
5. Dana's **History** lists each step once, in plain sentences.

### Lost connection

1. Run the story up to step 7.
2. In Ben's window, open the browser's developer tools and set the network to **Offline**.
3. Click **Confirm I am back**. The app says nothing was sent, and the cover stays active on both screens.
4. Go back online and confirm. A retry reuses the same idempotency key, so a double tap or a lost response can never
   end the cover twice or create a second history entry.

### Telugu

On a carer screen, choose **తెలుగు**. The whole handover flow switches, and the choice is ticked and announced as
selected. The welcome and lead screens say that they are English only. The Telugu wording still needs review by a
native speaker.

### Another unit sees nothing

Sign in as **Eli** (South Unit). South Unit reuses room numbers 12 to 18, yet Eli sees none of North Unit's cover, and
**Check a room** answers only from Eli's own data.

## Resetting

As Dana, click **Reset demo data** (local demo only), or run `npm run db:seed`.

## Where to look in the code

| Question | File |
| --- | --- |
| The coverage rule and its tests | `packages/domain/src/coverage.ts`, `packages/domain/test/` |
| The confirmation transaction and locks | `apps/api/src/services/covers.ts` |
| Idempotency | `apps/api/src/services/idempotency.ts` |
| Preview version | `apps/api/src/services/state.ts` (`previewVersion`) |
| Database constraints | `apps/api/drizzle/0000_init.sql` |
| Concurrency and rollback tests | `apps/api/test/concurrency.test.ts` |
| Lost-response handling in the app | `apps/client/src/api/hooks.ts` (`useAction`) |
| Browser tests | `e2e/tests/handover.spec.ts` |
