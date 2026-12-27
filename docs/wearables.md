# Wearables

For the G2 client overview, screenshots, symbols, pairing, and packaging, start
with [`../apps/even-realities-g2/README.md`](../apps/even-realities-g2/README.md).

The hub API is the shared surface for all wearable clients. Device apps are thin display/input adapters; they never talk to providers directly and never hold provider credentials.

## Even G2

- App: `apps/even-realities-g2`
- Hosted path: `/apps/even-g2/`
- Package: `@amoshydra/oktoso-even-g2`
- Display name: **Oktoso G2** (manifest limit is 20 characters; the phone surface says “Oktoso for Even G2”)
- Target: Even Hub plugin for Even G2
- Shared logic: `packages/wearable-core`

The first slice is deliberately narrow:

- phone pairing with a terminal QR, pairing link, raw pairing code, or bearer token; the hub is the app origin
- home with inbox count, recent sessions, and the current session
- inbox with up to five attention items, including automation approvals
- permission / unread / failure / automation approval detail and actions (Approve / Deny)
- automation approvals are fetched from `GET /api/v1/automation/approvals` and merged into the Inbox as blocking rows; decisions call `POST /api/v1/automation/approvals/:id/:action`
- attention forms are answered on the phone; a Needs you list keeps every pending form, the highest-priority one opens automatically, glass navigation never hides forms or drafts, and the glass lists no form rows
- the phone composer has its own reply target (follow the glasses or pin any recent session), so a reply can be written and sent without opening a session on the glasses; the question card follows the glasses' current session
- chat view of the latest transcript context with a full-response line viewport
- reply menu with canned and 4B-assisted suggestions
- question reply: when the latest assistant message asks a question, the chat footer shows `? Answer`; the ANSWER list contains choices plus `Type answer`, `More`, and `Read chat`. The list is the only capture container; the footer is a hint. Destructive choices confirm. The phone card shows the question and choice buttons above the keyboard.
- multiple-question batches: `ANSWER · 2 questions` routes to `Answer 2 questions`, one per glass screen; the phone batch card shows every question with its own choices and text field, then sends one numbered message and all answer metadata.
- question discovery: `GET /api/v1/questions` returns compact summaries for up to ten sessions. Home marks the current question and inbox rows use fixed glyphs for question, permission, approval, unread, and error states.
- subagent-aware attention: child sessions are excluded from `UNREAD`/`ERROR` noise and from the root-only Recent list. Child permissions and provider-native questions stay visible with a `›` marker because they can block the parent task.
- question detection at `GET /api/v1/sessions/:ref/question`; derived from the latest completed assistant message, with no provider-side question API
- stale-question protection: answer sends carry the question ID, message ID, and revision; a changed or resolved question returns `409` and the glasses show `ANSWER · changed` with `Review` / `Read chat`
- idempotent answer retry: one key per answer draft; the hub persists the accepted result for 30 days and matches it against the request payload
- numbered-choice extraction for agent replies
- full chat responses kept in memory and read through a six-line viewport; newlines and paragraph breaks are preserved, the footer shows line/message position and compact agent activity, chat opens at the start of the latest message, new messages preserve the reading position (or jump to their start only when already at the bottom), `New below` marks unseen content, slow swipes move one line, several rapid swipes accelerate gradually, and refresh never rebuilds the page or resets the reading position
- Markdown formatting is stripped for glass display; fenced code keeps its content and paragraph breaks are preserved
- hub message snapshots update chat immediately via SSE, with a four-second polling fallback only while SSE is disconnected
- stable message retention prevents line shifts when the rolling provider page changes
- overlapping chat fetches are sequenced, and chat rendering is serialized
- phone keyboard fallback
- opening a session stores a hub read marker so web and glass agree on unread state
- offline/retry polling with distinct auth, offline, provider-offline, timeout, rate-limit, not-found, and server states; recent-session and chat-open loading panels
- live/reconnecting/polling status on the home footer and phone connection pill
- unchanged attention lists are not rebuilt, so the G2 selection index is preserved across polls
- a glass-content signature skips page rebuilds and text upgrades when the visible header, body, footer, and list are unchanged

Voice capture and suggested answers ship; full session management and hardware acceptance are the follow-ups. The screen and interaction contract is in [`glass-ux.md`](glass-ux.md); the full design is in [`g2-question-flow.md`](g2-question-flow.md); the hardware acceptance run is in [`g2-hardware-validation.md`](g2-hardware-validation.md).

## Run locally

```sh
pnpm dev            # hub + web at 5175
pnpm dev:even-g2    # Even G2 web app at 5176
```

`dev:even-g2` reads the local `hub.config.json` (or `HUB_CONFIG`) for the hub host, port, and owner token, points the Vite `/api` proxy at that hub, and authenticates proxy requests with the owner token so the simulator skips setup. The token is not embedded in client code or written to `localStorage`. Override the target with `HUB_DEV_API`, or the token with `HUB_DEV_TOKEN`.

The dev proxy grants API access to anyone who can reach the Vite server, so use it only on a trusted network. For phone testing, pair the phone browser and use the cookie path instead.

The phone must be able to reach the laptop's LAN address. If the browser is already paired, the setup screen is skipped. Otherwise the setup screen accepts a pairing QR, a pairing link, a raw pairing code, or a token; the hub is the origin that served the app.

```sh
pnpm simulate:even-g2
```

The native EvenHub simulator requires a desktop GTK session. In headless environments, use the phone-side **Glasses preview** controls, which drive the same input handlers (`Up`, `Down`, `Select`, `Back`) against the current screen logic. Hardware/simulator input remains the final validation.

For hardware testing without packaging, load the built app from the hub:

```sh
pnpm build:single-port
pnpm start:local
```

`start:local` uses `.env.local` and the dev provider config. For production, use `HUB_CONFIG=./hub.config.json node dist/hub.js`.

The URL is:

```text
http://<hub-host>:8787/apps/even-g2/
```

Load `http://<hub-host>:8787/apps/even-g2/`. Create a pairing code with `p` in the hub terminal, then scan the QR or paste the link/code into **Pair this phone**. The app exchanges the code for a session token and stores it on the phone, so the Even Hub webview does not need the browser cookie. A browser paired through `/pair/<code>` also connects with the HttpOnly session cookie. Enter a token only as the fallback.

The hub serves `/apps/<app-id>/` generically, so future glass or watch apps can use `/apps/watch/`, `/apps/vision/`, and so on. Each app is built with its own Vite base and stored under `dist/apps/<app-id>/`.

For the optional packaged build, provide the hub at build time and whitelist its origin. The committed `app.json` only contains local and placeholder origins:

```sh
VITE_HUB_URL=https://hub.example.com pnpm --filter @amoshydra/oktoso-even-g2 build
HUB_ORIGIN=https://hub.example.com pnpm pack:even-g2
# multiple origins (for example public hub + local fallback):
HUB_ORIGINS=https://hub.example.com,http://192.0.2.10:8787 pnpm pack:even-g2
```

`HUB_ORIGIN` / `HUB_ORIGINS` must include the scheme and any non-default port.
The pack script writes every origin plus `http://127.0.0.1:8787` into the
generated whitelist at `.app.pack.json`, packs `dist`, and removes the temporary
manifest. Before a hardware run, use `pnpm build:single-port && pnpm hardware:check`; the checklist is in [`g2-hardware-validation.md`](g2-hardware-validation.md).

Packaged Even Hub builds may run under a different webview origin than the dev
server. Configure `cors` (or `HUB_CORS`) with that webview origin, not just the
hub URL, and use exact origins on a reachable deployment rather than `*`.
Mutating requests include `PATCH`, so the hub's CORS policy must allow it; the
built-in CORS middleware does. For trusted local hardware testing only,
`HUB_CORS=*` works; never use wildcard CORS on an exposed hub.

Remote or satellite links should terminate TLS in front of the hub and set
`publicUrl` so pairing links and the G2 build point at the same public origin.
The proxy must pass SSE through without buffering (`Cache-Control: no-cache` and
`X-Accel-Buffering: no` are already sent by the event stream). HTTP/2 is
recommended where the proxy supports it, since it lets the cookie/token,
snapshot, session, and event-stream requests multiplex over one connection.
The G2 webview uses the same combined `/api/v1/snapshot` boot request,
incremental `after`/`includeLast` message reads, SSE deltas, and GET retries as
the web client.

## Hub settings

The web Settings screen configures assistant behavior for wearable clients:

- **Reply assistance** — web/laptop suggestions: OpenAI-compatible endpoint, model, optional key, timeout, model thinking toggle
- **Voice transcription** — OpenAI-compatible STT endpoint, model, optional key, timeout

The Even G2 reply-suggestion override is configured in the Even G2 webview's
**Reply suggestions** panel instead of the hub web Settings. It can enable
glasses suggestions independently, use its own endpoint/model/key/timeout, or
fall back to the web reply settings.

The repository defaults are examples; set your own endpoint and model in Settings:

- Reply endpoint: `http://127.0.0.1:8080/v1`
- Reply model: configure the model served by that endpoint
- Thinking disabled through `chat_template_kwargs.enable_thinking = false`
- Voice transcription disabled until an STT endpoint is configured

A local llama.cpp router works without code changes. Point the base URL at the
router prefix (the settings screen appends `/models` and `/chat/completions`),
then set the model id that endpoint serves:

```
Base URL  https://<model-host>/llamacpp
Model     <model-id-from-that-endpoint>
Timeout   60000
```

Verified on 2026-11-16 with `scripts/reply-prompt-check.ts` against a local
router: five to six options per fixture in about 1.6 s, valid JSON every time.
Ollama exposes the same OpenAI-compatible shape at `/v1`, so it is a base-URL
change too; the default `gemma-3-4b-it` is a llama.cpp-style name, so set the
Ollama tag (for example `gemma3:4b`) explicitly.

Settings are hub-owned. API keys are write-only from the browser and are not returned by the settings API or included in the glasses package.

## Interaction model

| Input | Action |
|---|---|
| Tap / R1 tap | primary action |
| Left temple tap | back/secondary |
| Double tap | back |
| Swipe | move/scroll/page |
| R1 double tap | back/deny where applicable |

The current Even Hub SDK exposes click, double-click, scroll, foreground/background, and IMU events. It does not expose a hold/long-press event, so contextual menus use normal actions or the phone surface. The app handles foreground exit/enter by invalidating its paint cache and repainting on return.

When loaded through the Even G2 Plugin Loader, the app detects the loader's `?even_loader=1` parameter or proxy/session flag. It paints the first page with `rebuildPageContainer` because the host plugin session already holds the loader's containers, returns to the loader on Home Back (also exposed as a phone **Back to loader** button), and keeps the standard `shutDownPageContainer(1)` exit dialog for direct Even Hub launches.

The display is 576×288 monochrome and container-based. The app uses text/list containers with partial text upgrades where possible and image containers (288×144 tiles, up to four per page) for the full-screen image viewer and transcript image overlays.

## Future devices

`packages/wearable-core` contains device-neutral formatting, readable/activity and transcript projection predicates, image reference extraction, choice paging, and numbered-choice parsing. New clients should add a device app (for example `apps/<device>`) with its own bridge/input adapter and reuse the core plus the hub API. Smartwatches do not inherit Even Hub assumptions.
