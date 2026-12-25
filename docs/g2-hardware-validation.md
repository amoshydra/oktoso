# G2 Hardware Validation

This is the scripted acceptance run for the Even G2 client. The simulator and
the phone preview drive the same handlers, but hardware remains authoritative
for input feel, frame latency, reconnects, and long-session reading position.

Record one row per test in the results table. A failed row blocks release even
when the simulator passes.

## What this validates

- ring and temple input mapping;
- double-tap timing and accidental-back behavior;
- scroll cadence and acceleration;
- first-frame and input-to-frame latency;
- reconnect after backgrounding, network loss, and hub restart;
- long-session reading position and `New below`;
- pairing, token refresh, and expired credentials;
- single-question, free-form, stale, and multi-question answers;
- provider-native `question` tool calls in the chat answer flow;
- the gate-aware chat tap (`ANSWER`, `REPLY`, or `SESSION`);
- home, recent-session, and inbox question discovery;
- Inbox `More` expansion and the shown/total count;
- the Home version header, Home row order, and the manual reload/refresh path
  in Settings;
- Current-session restore after a reload;
- phone pairing-panel collapse after connection;
- idle behavior: no page rebuilds and no repeated polling while SSE is live.

## Preflight

```sh
pnpm install
pnpm typecheck
pnpm test
pnpm openapi:check
pnpm build:single-port
pnpm hardware:check
```

`hardware:check` verifies the G2 manifest version matches the root package, the
network whitelist is valid, and the built assets are present.

Start the local hub:

```sh
pnpm start:local
```

The app URL is:

```text
http://<hub-host>:8787/apps/even-g2/
```

For a packaged hardware build:

```sh
VITE_HUB_URL=https://hub.example.com \
  pnpm --filter @amoshydra/oktoso-even-g2 build
HUB_ORIGIN=https://hub.example.com pnpm pack:even-g2
# multiple origins: HUB_ORIGINS=https://hub.example.com,http://192.0.2.10:8787
```

Add the packaged webview origin to the hub's `cors` / `HUB_CORS` configuration;
the hub's CORS policy allows `PATCH` for the app's mutating requests. Terminate
TLS and pass SSE without buffering in front of a remote/satellite deployment.
Install the package through Even Hub, then open **Oktoso G2**.

If the webview has a different cookie jar, pair with the phone surface instead
of relying on the browser cookie. The G2 app accepts a pairing QR, a pairing
link, a raw pairing code, or a hub token.

## Pairing and onboarding

Create a code in the hub terminal with `p` and Enter.

| ID | Action | Expected |
|---|---|---|
| P1 | Open the G2 phone surface while disconnected. | Pairing panel is visible; glasses show `Pair in phone`. |
| P2 | Scan the terminal QR with **Scan QR**. | Camera opens, QR is recognized, the phone pairs without typing a token. |
| P3 | Paste the full pairing link and press **Pair this phone**. | Pairing succeeds; the session token is stored on the phone. |
| P4 | Paste only the pairing code and pair. | Same result as P3. |
| P5 | Reuse the same pairing code. | `That pairing link expired or was already used`; no session is stored. |
| P6 | Pair, close the app, and reopen it. | The stored session restores; the glasses go to Home. |
| P7 | Pair a browser through the hub `/pair/<code>` page, then open `/apps/even-g2/` in that browser. | Cookie restore connects without a token. |
| P8 | Enter an invalid token and press **Connect with token**. | `Connection failed`; the previous valid token is not overwritten. |
| P9 | Let a session token reach its refresh window, reopen the app, and open a chat. | The token refreshes silently; no re-pair is required. |
| P10 | After a successful pairing, look at the phone surface. | The pairing/token form collapses to `Connected · <hub>` with `Pair another`; tapping it expands the form. |
| P11 | Expire the session token and trigger a request. | The pairing form expands again with the session-expired message; pairing recovers without a relaunch. |

## Input and timing

Use a stopwatch or the phone **Glasses bridge** counters. The counters report
input handling time and the last page rebuild time.

| ID | Action | Expected |
|---|---|---|
| I1 | Ring tap on a list row. | The row opens; no double action. |
| I2 | Right temple tap on a list row. | Same as ring tap. |
| I3 | Double tap with a 250–600 ms gap. | Back exactly once. |
| I4 | Two slow taps more than 900 ms apart. | Two separate selects, not Back. |
| I5 | Double tap on an error screen. | Back still works. |
| I6 | Long-press the temple or ring. | No hidden action; the app does not depend on long-press. |
| I7 | Swipe slowly through a chat. | One line per swipe. |
| I8 | Swipe repeatedly quickly. | Acceleration caps at eight lines: `1, 1, 2, 2, 4, 8`. |
| I9 | Tap a footer hint. | Nothing happens; the footer is not a capture target. |
| I10 | Open the contextual menu on any screen. | `Reload app` is present; on the chat `Stop agent` and `Scroll to the bottom` are also listed, and selecting `Reload app` reloads the webview with a cache-busting query. |

Targets on hardware:

- input-to-frame: under 150 ms for a list selection;
- page rebuild: under 300 ms on the local hub;
- first frame after launch: under 500 ms with the hub reachable;
- scroll update: under 100 ms.

## Reconnect and backgrounding

| ID | Action | Expected |
|---|---|---|
| R1 | Background the app for 30 seconds, then resume. | SSE reconnects; the current screen is preserved. |
| R2 | Background for 10 minutes, then resume. | The session refreshes; no duplicate messages. |
| R3 | Disable Wi-Fi for 30 seconds while on Chat. | The app stays usable; polling resumes only while SSE is down. |
| R4 | Re-enable Wi-Fi. | The stream recovers and the chat updates. |
| R5 | Restart the hub while the app is open. | The app reconnects with the stored token or cookie; no crash. |
| R6 | Open Chat, scroll up, then receive a new message. | The reading position is preserved and the footer shows `New below`. |
| R7 | Scroll back to the bottom after R6. | The marker clears and the next message follows the bottom. |
| R8 | Leave the app idle for 60 seconds with SSE connected. | No page rebuilds, no repeated list refreshes, no log spam. |

## Long session reading position

Seed or open a session with at least 300 readable lines.

| ID | Action | Expected |
|---|---|---|
| L1 | Open the session. | The viewport starts at the latest readable message, not the oldest line. |
| L2 | Scroll to the top, close Chat, and reopen. | Chat reopens at the latest message; deliberate back-navigation is explicit. |
| L3 | Scroll to the middle and wait for a streaming update. | The reader keeps their line; no jump to the newest line. |
| L4 | Scroll to the bottom and receive a message. | The viewport follows the new message start. |
| L5 | Check the footer. | Line and message position are readable and do not clip at 576 px. |

## Question answers

| ID | Action | Expected |
|---|---|---|
| Q1 | Open a session whose latest message asks a yes/no question. | Footer shows `? Answer`; tap opens `ANSWER` with Yes/No. If the summary clips, `Read question…` is the first row. |
| Q1b | Open a free-form question and move the marker onto `Suggested answers`. | The fetch starts before the click; the list opens instantly and moving away/back does not fetch again. |
| Q2 | Tap a choice. | `SENT` shows the exact text; the hub accepts it once. |
| Q3 | Select a destructive choice. | `CONFIRM` appears with Send/Cancel; Cancel returns to the choices. |
| Q4 | Choose **Type answer**. | The phone keyboard focuses; sending updates the chat. |
| Q5 | Answer on the phone card instead of the glasses. | The same question is resolved; the glasses stay on their current screen unless they were already in the answer flow. |
| Q6 | Answer on the web, then tap the stale choice on the glasses. | `ANSWER · changed`; Review reloads or Read chat exits. |
| Q7 | Retry a failed send. | The same idempotency key is reused; no duplicate message appears. |
| Q8 | Answer a question with a provider-native form. | Opening the Inbox question row lands on `ANSWER`; a choice sends in one tap through the provider form reply, and the phone form remains available for complex fields. |
| Q9 | Trigger a provider-native `question` tool call (not a form). | Footer shows `? Answer`; tap opens `ANSWER` with the tool choices and free-text fallback. |
| Q10 | Tap Chat while the agent is running with no pending question. | `REPLY` opens with grounded model suggestions and `Stop`; typing stays on the phone card. |
| Q11 | Tap Chat after a finished turn with no question or decision. | `REPLY` opens with grounded next/verify/extend/ask suggestions; typing stays on the phone card. |
| Q12 | Tap Chat when the gate says a decision is ready. | `REPLY` opens with model answer / `Alt:` / `Ask:` first. |

## Multi-question batches

| ID | Action | Expected |
|---|---|---|
| B1 | Open a session whose latest message asks two questions. | Footer shows `? Answer`; the ANSWER header shows `ANSWER · 2 questions`; the only batch row is `Answer 2 questions`. |
| B2 | Open the phone. | The batch card already shows every question; no glass action is needed. |
| B3 | Select choices and type free-form answers. | Each question keeps its own selection; typing clears only that question's choice. |
| B4 | Press **Send answers** before answering all questions. | The send is blocked and names the missing question. |
| B5 | Answer every question and send. | The hub receives one message with numbered answers; `SENT` reports two answers. |
| B6 | Check the provider transcript. | The message is `1. …` / `2. …`; answer metadata carries both question IDs and the shared revision. |
| B7 | Answer one question on the web while the batch card is open, then send. | `409` becomes `ANSWER · changed`; no partial batch is sent. |
| B8 | Use `More` from the batch screen. | `More replies`, `Read chat`, and `Stop` still work. |

## Question discovery

| ID | Action | Expected |
|---|---|---|
| D1 | Leave a session with a pending question, then open Home. | The `Current` row starts with `?`. |
| D2 | Open Recent with a pending question in one of the five sessions. | That row reads `QUESTION · <session>`. |
| D3 | Open Inbox with an unread session whose latest message asks a question. | The row reads `QUESTION` instead of `UNREAD`. |
| D3b | Open Inbox with an unread session that has no question. | One tap opens the chat directly; no Mark read / Open chooser, and the row is read on return. |
| D3c | Open Inbox with a failed session. | One tap opens the chat; the menu offers `Dismiss failure`, and the Inbox row clears after it. |
| D4 | Open an Inbox question row. | It opens `ANSWER` directly, with one tap to send a choice; a summary-only unread row still shows the question detail. |
| D5 | Answer the question and return to Home/Inbox. | The marker clears without reopening the session. |
| D6 | Put the hub behind a slow or failing provider. | Discovery omissions do not clear existing markers; the app stays usable. |
| D7 | Let a subagent finish without asking anything. | No `●` unread row appears for the child; Recent still shows only root sessions. |
| D8 | Trigger a child permission or provider-native question. | The inbox shows a `›■` or `›?` row; a question row opens `ANSWER` directly, and the phone form still resolves the child question prompt. |
| D9 | Check the status glyphs. | `● ? ■ ▲ ! ▶ ▼ ◇ ◆ ›` render without tofu; `⚿`, `✓`, `↳`, `✕`, `✖`, `✔` are not used. |
| D10 | Open Home → **Symbols**. | The full legend scrolls, every row is readable, and Back returns Home. |
| D11 | Open the phone **Symbol guide**. | It expands and matches the glass legend. |

## Home and settings

| ID | Action | Expected |
|---|---|---|
| S1 | Open Home after pairing. | Header reads `OKTOSO · v<version>`; row order is Inbox, Unsent? , Retry/failure?, Recent, Current?, Symbols, Settings. |
| S2 | Open Settings. | List rows are only `Refresh data` and `Reload app`; connection, version, and last refresh appear as body text, not selectable rows. |
| S3 | Tap `Refresh data` with the hub online. | Attention and question markers update; notice reads `Refreshed just now.`; `Last refresh · HH:MM` appears in the body. |
| S4 | Stop the hub, then tap `Refresh data`. | Notice reads `Refresh failed · <state>`; Back still returns Home. |
| S5 | Double-tap Back from Settings. | Home returns; the version header remains. |
| S6 | Tap `Reload app` after deploying a new build. | The new build loads immediately from the hub without touching the phone; the current screen and position are lost. |
| S7 | Open a session, return Home, then reload the app. | The Home `Current` row restores the last session with its title and project; tapping it reopens the chat. |
| S8 | Add enough attention items to exceed the Inbox cap. | Header reads `ATTENTION <shown>/<total>` and a `More · n` row expands the full list. |
| S9 | Double-tap Back on Home after a normal Even Hub launch. | The system exit-confirmation dialog appears. |
| S10 | Open the app through the Even G2 Plugin Loader, then double-tap Back on Home. | The glasses return to the loader list; the phone shows **Back to loader**. |
| S11 | Switch away to another app and return to the foreground. | The current screen repaints without duplicating containers. |

## Attention and forms

| ID | Action | Expected |
|---|---|---|
| A1 | Approve and deny a permission request. | The inbox updates and the glasses return to the list. |
| A2 | Open the phone while a boolean/select form is pending and the glasses are on Home. | The form is already on the phone; the glass lists no form row. With two pending forms, both are in the Needs you list. |
| A3 | Fill half the form, press Back on the glasses, then reopen the phone. | The draft is retained. Cancel returns the form to the list; submitting on the phone does not navigate the glasses. |
| A4 | Trigger a provider error session. | The inbox shows `ERROR`; dismiss works. |
| A5 | Have more blocking items than the initial Inbox slots. | Every blocking item is reachable; unread rows are capped first, and `More` reveals the rest. |
| A6 | While the glasses are on Home, pick another session in the phone's **Reply to** field and send a reply. | The composer enables; the reply is posted to that session; the glasses stay on Home. **Follow glasses** brings the question card back. |

## Connection failures

| ID | Action | Expected |
|---|---|---|
| F1 | Stop the hub while the app is open. | The existing screen remains readable; a failed action shows `HUB OFFLINE` with Retry/Back, and background refresh adds an inline retry row. |
| F2 | Start the hub again and tap Retry. | The app reconnects without a relaunch when credentials are still valid. |
| F3 | Revoke the owner token and restart the hub. | A request shows `SESSION EXPIRED` with `Pair this phone`; no crash loop. |
| F4 | Make a provider fail while opening Recent. | The loading state ends with an inline `Retry · Agent offline` row; Back returns Home. |
| F5 | Open Chat while a provider is slow. | `Opening session…` appears immediately; Back still works. A timeout shows `TIMEOUT` with Retry/Back. |
| F6 | Drop SSE while keeping HTTP available. | The home footer changes from `Live` to `Polling` or `Reconnecting`; the phone pill matches. |
| F7 | Trigger a 429 from the hub. | The failure reads `HUB BUSY` and offers Retry. |

## Results

Copy this table into the hardware run notes.

| ID | Result | Latency | Notes |
|---|---|---|---|
| P1–P11 |  |  |  |
| I1–I9 |  |  |  |
| R1–R8 |  |  |  |
| L1–L5 |  |  |  |
| Q1–Q12 |  |  |  |
| B1–B8 |  |  |  |
| D1–D11 |  |  |  |
| S1–S8 |  |  |  |
| A1–A5 |  |  |  |
| F1–F5 |  |  |  |

Record the device, firmware, Even Hub version, hub version, and network path
(LAN, tunnel, or local) at the top of the notes. Attach the phone bridge
counters for any latency failure.

## Current limits

- The glass page has one event-capturing container. The list owns input and the
  footer is a hint.
- There is no long-press event in the SDK. Do not add a required long-press.
- Four rows are visible; longer lists scroll.
- Voice capture uses the glasses microphone but real-hardware acceptance is
  still pending. The phone remains the keyboard for long or free-form answers.
- Hardware validation cannot run in CI. The preflight script checks the
  manifest and build artifacts, and `layout.test.ts` snapshots container
  geometry, footer position, and the one-capture rule. Real input, latency, and
  reconnect behavior still need the glasses.
