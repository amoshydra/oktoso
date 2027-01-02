# Visual Design Audit

> Status: frozen in [`design-v1`](design-lock.md) on 2026-10-26. Session transcript revision `design-v1.1` applied 2026-10-27; chat shell alignment applied 2026-11-02; wide-field layout revision applied in `design-v1.13` on 2026-11-15, aligned to the reading column in `design-v1.14`, given the mobile collision fixes in `design-v1.16`, the accessibility pass in `design-v1.17`, the accessibility follow-ups in `design-v1.18`, and session rename plus search label alignment in `design-v1.19`.

Scope: the web prototype and the design tokens in `docs/prototypes/styles.css`. The information architecture and flows are recorded in `docs/ui-ia.md`; the shipped IA is Overview + Providers-in-Settings.

## What was wrong

The first pass used a narrow neutral range. Text contrast passed for primary copy, but the surfaces, borders, and secondary text sat too close to the background.

Measured with WCAG 2.2 contrast ratios:

| Pair | Before (dark) | Before (light) | Problem |
|---|---:|---:|---|
| Faint text on background | 3.23 | 2.46 | Failed 4.5:1 for small text |
| Muted text on background | 6.16 | 5.01 | Passed, but close to the floor in light mode |
| Border on surface | 1.24 | 1.27 | Cards and inputs blended into the page |
| Border on background | 1.31 | 1.19 | Section edges disappeared |
| Surface on background | 1.05 | 1.05 | Panels read as one flat field |
| Primary button text | 8.29 | 5.16 | Fine, but the button had no clear secondary style |
| Status color on surface | 10.68 | 5.02 | Color passed; the status element had no container |

The component layer made it worse:

- Buttons and chips were transparent with a weak border.
- Status was a dot plus text, not a visible control.
- Attention cards separated themselves with color only.
- Active session and nav states used a surface that was almost the same as the background.
- Inputs used the page background and a weak border.
- Focus relied on a subtle border change.

## What changed

### 1. A real surface ladder

The interface now has six levels:

| Level | Dark | Light | Use |
|---|---|---|---|
| Canvas | `#08090b` | `#eef1f5` | Page background |
| Rail | `#0d0f13` | `#f7f9fc` | Navigation rail, top bar |
| Panel | `#111419` | `#ffffff` | Sidebar, details |
| Card | `#16191f` | `#ffffff` | Cards and raised rows |
| Raised | `#1d2129` | `#f5f7fa` | Inputs, chips, hover |
| Active | `#272c36` | `#e8edf4` | Active rows and pressed states |

The difference between canvas and panel is small by design. Borders and shadows carry the separation, because raising every surface creates noise.

### 2. Border hierarchy

| Token | Dark | Light | Use |
|---|---|---|---|
| `border-subtle` | `#2a2f38` | `#d6dce5` | Internal dividers, list separators |
| `border` | `#3f4652` | `#c3cbd6` | Card edges, panels |
| `border-strong` | `#5f6878` | `#808a99` | Inputs, buttons, chips, active rows |

`border-strong` reaches 3.13:1 on the dark card surface and 3.49:1 on white. That clears the WCAG non-text contrast target for interactive boundaries. Card edges use the softer border because the surface and shadow already separate them.

### 3. Text tiers

| Token | Dark | Light | Contrast on card |
|---|---|---|---:|
| Text | `#f4f6f9` | `#111318` | 16.26 / 18.58 |
| Muted | `#b5bcc8` | `#4f5764` | 9.21 / 7.29 |
| Faint | `#8f97a5` | `#626b78` | 5.98 / 5.39 |

Faint text now clears 4.5:1 on cards and the canvas. Timestamps, labels, and hints stay quiet without disappearing.

### 4. Controls look like controls

- Secondary buttons and icon buttons use a raised surface, a strong border, and a small shadow.
- Chips use the same treatment. Active chips use an accent tint and accent text.
- Inputs use the raised surface with a strong border. Focus adds an accent border and a 3px accent ring.
- The composer uses a raised surface, a strong border, and a larger shadow. Focus is obvious.
- The send button stays a solid accent block.
- Danger actions use a tinted surface and a danger border.

### 5. Active and selected states

- The active session row gets a raised surface, a strong border, a small shadow, and a 2px accent bar.
- The active nav item gets a raised surface, a border, an accent icon, and an inset accent bar.
- The mobile bottom navigation uses an accent top line and accent icon.
- Hover states raise the surface and strengthen the border instead of changing text color alone.

### 6. Attention is visible before it is read

- Blocking cards use a left warning bar, a warning border, and a subtle warm tint.
- Type badges have a filled surface, colored text, and a colored border.
- Inline permission cards use the same visual grammar inside the transcript.
- Status chips are pill-shaped with a tinted border, so status survives a grayscale screenshot.

### 7. Depth without decoration

- Cards use `shadow-sm`.
- Hovered cards and the composer use `shadow-md`.
- Modals and mobile sheets use `shadow-lg`.
- Inset highlights are minimal. The goal is legibility, not glass effects.

### 8. Focus and accessibility

- Every interactive element gets a visible 2px accent outline on `:focus-visible`.
- Controls use the strong border, so their boundaries are visible without focus.
- Status uses a label and a dot, not color alone.
- Muted and faint text remain distinct from primary text.
- Primary actions, option buttons, and icon-only controls use 44px targets on mobile. The bottom navigation is 54px of content plus the bottom safe-area inset, so gesture bars and edge-to-edge Chrome do not compress its icon and label row.

## Design-lead review: what mattered next

The first pass fixed the contrast failure. The second pass treated contrast as a floor, not the goal.

The remaining problems were hierarchy, rhythm, and semantics:

1. **Hierarchy was flat.** Page title, card title, session title, metadata, and badge text were all within a few pixels of one another. The interface was readable but the eye had no clear entry point.
2. **Color carried conflicting meanings.** OpenCode used a mint close to success, Hermes used the warning amber, and Open WebUI used an accent-like blue. Provider identity, session status, attention, and unread could all appear as tiny dots in the same row. The current rule keeps provider marks neutral, gives status its one dot, attention its one amber marker, and unread one trailing read-state dot.
3. **Typography was a continuum.** The stylesheet used 17 font sizes, including 8px, 9.5px, 10.5px, 12.5px, and 13.5px. That is accumulation, not a system.
4. **Spacing was locally tuned.** More than 50 padding combinations made cards and controls feel subtly uneven.
5. **Edge cases broke the polish.** Inputs had a double focus ring. Mobile filters clipped a chip. The mobile modal pushed its primary action below the fold.

### Second-pass changes

- **Six type roles:** 10, 11, 12, 14, 16, and 20px. Body and chat prose are 14px. Page and card titles are 16px. Only 400, 500, 600, and 700 weights remain.
- **Typefaces:** Inter Variable for the UI and IBM Plex Mono for code and identifiers, self-hosted through Fontsource. The six-size scale and weight rules are unchanged.
- **A stronger page frame:** the topbar owns the page title. Duplicate content headings were removed, and page content now aligns to the topbar instead of floating in a centered column.
- **State color is exclusive:** provider marks are neutral in lists. Provider accents appear only on the Providers screen. Status keeps one dot and attention one amber marker. Unread is a read state, revised on 2026-11-29 to a 5px accent dot with accent time in the trailing metadata plus the 600-weight title; it never recolors the status dot.
- **A spacing and radius system:** 4, 8, 12, 16, 24, and 32px spacing; 4, 8, 12, 16, and pill radii. Optical 2px exceptions remain for rails and count badges.
- **One focus language:** buttons and links get a 2px accent outline. Inputs get the same outline at a tighter offset. Their old box-shadow rings were removed.
- **Responsive containment:** details becomes a right-side overlay below 1320px and a column above it. Filter chips wrap below 420px. Provider machine names drop below 480px. The external chat action drops below 360px. Form fields are 16px to avoid browser zoom. Modal footers are pinned while the form body scrolls.
- **Inline credential hints:** the provider form explains where its secret comes from with the existing muted hint type at 12px, so no new control, color, or component enters the system. Prose stays on the shared 1.5 line height and inline commands use IBM Plex Mono.
- **Accessibility labels:** session status, unread, and needs-attention states now have screen-reader text instead of relying on a colored dot. The unread dot is decorative; the accessible name carries the state.

The card border remains softer than the control border. Cards are structural; controls must clear 3:1. Pushing every card edge to 3:1 would turn the interface into a wireframe.

### Still worth a follow-up

- The details overlay transition is intentionally immediate. If the implementation animates it, use transform and opacity only.
- Search result and session-table rows are clickable `div`s in the prototype. They need button semantics and full keyboard focus behavior before implementation.
- The modal closes with Escape but does not yet trap focus; add a focus loop before shipping.
- Real provider content will stress this system with long titles, images, and wide code. The type and spacing rules are ready for that pass.

## After measurements

| Pair | After (dark) | After (light) |
|---|---:|---:|
| Text on canvas | 18.40 | 16.40 |
| Muted on canvas | 10.43 | 6.44 |
| Faint on canvas | 6.77 | 4.76 |
| Text on card | 16.26 | 18.58 |
| Muted on card | 9.21 | 7.29 |
| Faint on card | 5.98 | 5.39 |
| Border on card | 1.85 | 1.64 |
| Strong border on card | 3.13 | 3.49 |
| Accent on card | 9.56 | 6.70 |
| Success on raised | 9.97 | 6.16 |
| Warning on raised | 11.19 | 5.95 |
| Danger on raised | 7.51 | 6.03 |
| Primary button text | 10.88 | 6.70 |

Tinted labels and controls remain above 4.5:1 in both themes. The lowest light-mode tinted label is 4.94:1 (error badge); the lowest dark-mode tinted label is 6.01:1 (error badge).

## Component rules

- **Cards:** `surface`, `border`, `shadow-sm`. No transparent cards on the canvas.
- **Controls:** `surface-2`, `border-strong`, `shadow-sm`.
- **Inputs:** `surface-2`, `border-strong`, accent focus ring.
- **Active rows:** `surface-2`, `border-strong`, 2px accent inset.
- **Blocking attention:** warning left bar, warning border, warm tint.
- **Status:** pill with a tinted border and a label.
- **Dividers:** `border-subtle`.
- **Modal and sheets:** `surface`, `border-strong`, `shadow-lg`.
- **Focus:** 2px accent outline. Buttons use a 2px offset; inputs use 1px; the composer owns the focus ring for its textarea.

## What did not change

- The IA, routes, screen structure, and interaction model.
- The desktop three-column layout and mobile bottom navigation.
- The attention priority model.
- The provider and session data model.
- The glasses and VR adaptations.

## Remaining notes

- Card borders sit below 3:1 because they are structural, not interactive. Interactive controls use the strong border.
- Decorative dividers use the subtle border. They are not the only cue for a boundary.
- A future high-contrast theme can raise `border` and `border-subtle` without changing layout.
- The prototype is mock data. Real provider content may include longer text, images, and code, which will need a second pass after the API is live.

## Session transcript revision (design-v1.1)

The transcript reading model changed after live providers exposed 1,000+ message sessions:

- Initial load is newest-first and starts at the latest message.
- Older pages load at the top with scroll anchoring; the oldest message is never the initial page.
- Message prose renders sanitized Markdown.
- Tool/reasoning rows are compact disclosures; consecutive tool-only assistant turns collapse into an "Agent activity" block.
- The session title, back action, and status stay in the fixed topbar; interrupt stays in the pinned composer and details panel.

The type scale, spacing, radii, palette, semantic color rules, navigation, and all other screens remain `design-v1`. The pre-existing prototype remains the visual reference for those surfaces.

## Auth affordance (2026-10-31)

- The signed-out screen gained a secondary **Scan pairing QR** action when the browser is a secure context and exposes the Barcode Detection API, plus a camera overlay with one cancel action and an inline error.
- The action reuses existing surfaces, borders, radii, and control styles. It adds no new type, spacing, or color tokens.
- The server-rendered `/pair/<code>` confirmation page sits outside the app shell and uses the same neutral palette.
- The action is hidden on unsupported or insecure browsers. The phone camera app remains the fallback.
- The signed-out copy leads with the three pairing steps (run `oktoso pair` or `p`, open the link, click Pair this device) before one token/pairing form. The field accepts a token, a `/pair/<code>` link, or a 22-character pairing code and routes links/codes to the confirmation page. The steps and divider reuse the existing muted/faint type roles, spacing scale, and subtle border; no new token was added.
- Search Messages adds one optional `Deep search` chip beside the scope chips, reusing the existing chip grammar. Its summary appends the scanned-session count and `partial` when coverage is incomplete; results use the existing badge surface (`Search index` or `Deep search`). No new layout, color, type, or spacing token was introduced.

## Brand mark (2026-11-02)

The placeholder `OK` and `AH` blocks were replaced by the Oktoso mark: an accent
tile with a dark octagonal hub and a centered node.

- The mark uses only `--accent` and `--on-accent`, so it follows the active dark
  or light theme. It adds no type, spacing, radius, or color token.
- Sizes are 36px in the rail and 40px on the signed-out and pairing surfaces.
  The rail mark is the only logo in the app shell; page content does not repeat
  it. The Even G2 phone setup page uses the same 36px mark.
- The pairing page uses the fixed dark-theme mark and the shared favicon.
- `apps/web` now ships `favicon.ico`, an SVG favicon, 16/32/48px PNG fallbacks,
  an Apple touch icon, 192/512px app icons, maskable icons, and a web manifest.
  The geometry and regeneration steps are in [`brand/README.md`](brand/README.md).
- The README banner is composed from the prototype at 1440px and the same mark.
  It changes no product screen. `pnpm brand:screens` regenerates the screenshots
  and banner, and CI runs `pnpm brand:check` to catch stale sources or images.

## Chat shell revision (2026-11-02)

The production chat now follows the design-v1 shell instead of the Phase 2 page-flow layout. No new type, spacing, radius, or color tokens were introduced.

- The fixed topbar owns the session title as the page `h1`, the provider/status subline, the back action, and the details toggle. The duplicate 12px sticky header and the hero card were removed.
- The transcript is its own scroll region. The composer is pinned below it, so replying no longer requires scrolling to the end.
- A "Jump to latest" pill sits in a reserved footer lane inside the transcript frame and reads "Input needed" when blocking attention is waiting below.
- Details is a 300px column above 1320px, a right-side overlay from 761 to 1319px, and a bottom sheet at 760px and below. The overlay traps Tab, closes on Escape or the scrim, and restores focus.
- Permission, approval, question, and error attention render inline at the end of the transcript. Permission actions and the question form were verified against the fake providers; resolving a request removes the card without a page reload.
- Date separators group messages by day. Timestamps show the hour and minute instead of seconds. Role labels read `You` and `Agent`.
- Provider errors extract the provider message instead of dumping JSON. The message error remains as a fallback when no attention item exists.
- Developer chrome was removed from the chat and global footer: the phase badge, the design-reference footer, and phase suffixes in the topbar. No phase copy remains in the product surfaces.
- Mobile send is a 32px icon button with an expanded 44px hit area, and it sits at the end of the composer bar beside the selection picker. The hint no longer needs to act as a spacer.
- The activity chevron is now an `aria-hidden` element, so it no longer enters the disclosure's accessible name. The composer has an explicit label. Status and error states keep their text labels.
- Markdown links and image sources resolve against the provider base URL instead of the hub origin. Absolute URLs stay absolute, `mailto:` and `tel:` links stay local, and unsafe schemes or data images are removed. Safe data images render; unresolvable images become an inline fallback.
- File parts use the same resolver. Image files render inline with a caption; other files keep an Open action. Open WebUI image/file content parts and `files` arrays are normalized into file parts, and OpenCode form descriptions are preserved as question detail.
- An opened agent activity group stays open while new activity appends because the disclosure key is now the first message in the group, not the changing last message.
- The details panel falls back to the provider base URL when a session has no native URL, so OpenCode sessions also get an Open in provider action.

Verification: dark and light themes at 1440, 1024, 390, and 320px. No horizontal page overflow; code blocks and tables scroll inside their containers. The browser console is clean. Lighthouse accessibility is 100. Keyboard Escape and focus return were checked for the details overlay.

Remaining: the desktop session sidebar from the prototype, message editing as a tree operation, Open WebUI attachment sending, a full session-family tree, and a final message-measure pass once the sidebar narrows the chat column.

## Session selection picker (2026-11-02)

The composer now exposes the provider’s session selection instead of leaving model and agent control to provider-native screens.

- The picker loads `ProviderOptions` for the session provider. Agent and model selects appear when the provider returns options; a reasoning select appears only when the selected model exposes variants.
- Agent and model labels use the provider’s names. Variant IDs are humanized (`max` → `Max`) because OpenCode does not provide labels for them.
- Changing a selector posts to `/api/v1/sessions/{ref}/selection` and updates the session. The document header, details panel, and picker stay in sync.
- OpenCode uses its dedicated `/api/session/{id}/agent` and `/api/session/{id}/model` routes. Model variants are sent as `Model.Ref.variant`.
- Open WebUI updates the chat’s `models` array; it has no agent or variant selector.
- The picker is disabled while the agent is running. A failed change restores the previous values and shows an inline error.
- The picker lives in the composer bar. Field labels are visible at desktop widths and hidden at 1100px and below; the mobile selects use the 12px compact control role with zero horizontal padding, while text entry stays at 16px to avoid browser zoom. Send collapses to a 32px icon button below 760px so Agent, Model, Reasoning, and Send share one row at 390px and 320px without horizontal overflow. When desktop Undo and the hint leave too little width, the options group wraps internally instead of clipping the last select behind a hidden scroller.

Verified at 1440, 1024, 390, and 320px in dark and light themes. Changing reasoning from `max` to `high` updated the session to `commandcode/claude-sonnet#high`; changing the agent to `plan` updated the document header. Open WebUI showed a model-only picker. The contract now includes `ModelVariant` and `SessionSelectionInput`; the OpenAPI document is regenerated.

## Page chrome and control alignment (2026-11-07)

The remaining Phase 0 page chrome was removed from the product screens so the topbar is the only page header again. No routes, tokens, type roles, spacing steps, radii, or semantic color rules were added.

- Inbox, Sessions, Search, and Providers no longer open with a hero card. Inbox keeps its filters and one quiet Refresh action in a toolbar; Sessions keeps a compact page lead with Refresh and New session; Search and Providers start directly with their first panel. Overview keeps its usage report; the runtime surface is now one closed `Hub health` disclosure (see 2026-12-15).
- The hero gradient was removed. The hero is now a normal `surface` card.
- The topbar and page content share one gutter: 24px on desktop and 16px on mobile. The topbar title, filters, panels, and page actions now start on the same x-axis.
- The rail and mobile bottom navigation use the shared 16/18px line-icon set instead of lettermarks. Back, theme, close, branch, and disclosure controls use the same set instead of text glyphs. The attention badge is 10px/700, not 9px/800.
- Desktop controls are 32px high (`btn small`, chips, icon buttons); quiet message actions remain 28px. Mobile controls keep the 44px target, except the 32px composer send that keeps its expanded hit area.
- The Settings assistant cards pin their footer actions to the card bottom, so Save/Load models align across the two-column row.
- The wide composer keeps every selection readable: Agent/Model/Reasoning wrap inside the options group when the Undo action and hint would otherwise clip them. The hint keeps its full width; its idle copy is the short `Ctrl/⌘ Enter`.

Verification: 1440, 1024, 390, and 320px in dark and light. No horizontal overflow; the console is clean apart from the existing `apple-mobile-web-app-capable` deprecation warning.

Remaining: per-message model overrides are not implemented, the New session form still creates with the provider default variant, and providers that do not expose options get no picker. The session selector is the only scope; a mid-run change applies from the provider's next model call.

## Model selector grouping (2026-11-08)

The composer and New Session model pickers now group options by the upstream model provider. The OpenCode catalog in the live hub returned 120 models across four providers, which made a flat select hard to scan.

- The model option keeps its existing native `<select>`. Grouped options use `<optgroup>` with humanized provider labels (`OpenCode`, `OpenCode Go`, `Command Code`, `llama.cpp`).
- Provider order and model order follow the provider response; groups are not alphabetized or re-sorted. Models without provider metadata and a selected model missing from the catalog remain ungrouped options.
- A catalog with one group or no provider metadata stays a flat list, including Open WebUI’s model list.
- Native select was kept deliberately: it preserves keyboard typeahead, the platform mobile picker, and screen-reader group semantics without adding a new popover, focus layer, or design token. A searchable combobox is a follow-up only if model catalogs grow beyond what grouped native scrolling can handle.

Verified at 1440 and 390px in dark and light. The composer select exposed four optgroups with 120 options; selection and reasoning variants are unchanged. The selectors stay editable during a run; the change applies from the next model call.

## Model switching during a run (2026-12-13)

Steer and queue let a message reach the agent while it runs, but the selector was disabled until the turn ended. That left no way to choose the model for the steered or queued message. OpenCode defines a session model switch as taking effect "from its next model call on", so the provider already supports the flow the composer refused.

- Agent, model, and reasoning stay editable during a run. Only a selection write already in flight, or a send already in flight, disables them; a send waits for a pending selection so the prompt cannot be admitted on the old model.
- The sheet note reads `Applies from the next model call.` while the turn runs and `Applies to this session.` at rest.
- On OpenCode the switch is session-scoped, not per message: the prompt API has no model field, and a mid-run change also affects the remaining steps of the current turn. Hermes accepts a model per run, but the selector still edits the session model; a steer keeps the running model. A future per-message override on OpenCode would need a provider field that does not exist today.
- Open WebUI is unchanged in practice: its send blocks until the response completes, so the send-in-flight lock covers the run.
- Hermes reads its catalog from `GET /api/model/options`, persists a selection with `POST /api/sessions/{id}/model`, and passes `model`/`provider` with each `/v1/runs` body. A steer keeps the running model; the change applies to the next run.

Verified in the chat e2e with a running session fixture: the Agent and Model selects are enabled, the note reads `Applies from the next model call.`, and choosing another model posts the selection while the run is active. A second chat e2e opens a Hermes session and selects from its provider catalog. No type, spacing, radius, or color token changed.

## Mobile composer placeholder (2026-11-08)

The composer now uses the static `Reply…` placeholder. The full session title stays in the textarea’s `aria-label`.

Previously the placeholder was `Reply to <session title>…`. At 360px and below, a 70-character title wrapped to three lines at the mobile 16px text scale, but the two-row composer textarea is only 64px high. Its `scrollHeight` was 88px, so the last line of the placeholder was clipped. The static placeholder removes the overflow without hiding the session title from screen readers.

Verified at 320, 360, 375, and 390px; the textarea now reports `scrollHeight === clientHeight` with an empty draft.

## Chat sidebar (2026-11-02)

The desktop chat now includes the prototype’s session sidebar.

- The sidebar is 300px, sits between the rail and the transcript, and uses the panel surface with a right border.
- It has search, provider and status filters, Today/Yesterday/Earlier groups, session rows, status dots, attention badges, and an active row with the raised surface, strong border, and 2px accent inset.
- The list loads the newest 100 sessions and refreshes after session events. The active session is injected and sorted into the list if it falls outside the loaded page.
- The transcript reading column is capped at 728px inside the panel. The panel frame may be 920px, but the prose measure stays at 728px; the 48px bottom inset gives the floating jump a clear gutter.
- The sidebar is hidden and unmounted at 760px and below; mobile chat keeps the full-width route.
- The All sessions action returns to the full list.

Verified at 1440, 1024, 390, and 320px. Search, provider/status filtering, active-row switching, and All sessions were exercised against the live provider. No horizontal overflow.

## Attachment proxy (2026-11-02)

Private provider images and files now render through the hub instead of the browser hitting the provider directly.

- `GET /api/v1/attachments?provider=<id>&url=<absolute URL>` requires hub auth and uses the selected provider’s credentials.
- The provider adapter resolves the request. It only accepts URLs on the configured provider origin, rejects credential-bearing URLs, follows at most three same-origin redirects, and caps the body at 20 MB.
- The hub serves only known raster image types inline. Other known types are downloaded; unknown types are forced to `application/octet-stream`. Every response sets `X-Content-Type-Options: nosniff`, a sandbox CSP, and a private cache policy.
- The web client fetches provider resources with its normal hub auth, then renders a blob URL. This works for both paired cookie auth and the pasted owner-token fallback; a plain `<img src="/api/v1/...">` would drop the bearer header.
- Markdown images, image file parts, and file Open actions all use the same path. Third-party public images still load directly.
- OpenCode writes project-relative file references (`docs/spec.md`, `docs/concepts/plot.png`). Those are resolved through the provider’s `/api/fs/read/...` endpoint with the session directory, not against the provider origin root. Markdown links use the authenticated proxy; clicking one fetches the provider file with the session credentials.
- Verified live on a session with ten attached storyboard images: each rendered at 1400×940 or 1440×900 from a blob URL, and clicking a Markdown link fetched the file through the proxy with HTTP 200. One reasoning block references `concepts/storyboards/01-browse.png` while the file is under `docs/concepts/...`; that path falls back because it does not exist relative to the session directory.
- Verified with provider resource tests for same-origin fetches, same-origin redirects, cross-origin rejection, 20 MB limits, auth errors, and missing files; hub tests for inline/download headers, cross-origin rejection, and auth; and a browser run with the owner-token fallback where markdown images and image file parts rendered from blob URLs.
- The desktop session sidebar and branch/model controls remain broader follow-ups.

Files changed: `packages/providers/src/http/resource.ts`, `packages/providers/src/types.ts`, both provider adapters, `packages/hub/src/http/routes/attachments.ts`, `packages/hub/src/app.ts`, `packages/client/src/hub-client.ts`, `apps/web/src/app/markdown.ts`, `apps/web/src/app/App.tsx`, `packages/testing/src/fake-providers.ts`, and the new provider/hub/web tests.

## Chat interaction additions (design-v1.2)

The copy action and hub-backed dictation are additive. They reuse the existing
type scale, spacing, radii, surfaces, borders, and focus grammar.

### Copy

- One quiet action after a completed assistant message with text. It is 11px,
  `--faint` on the page background, with a transparent border that becomes a
  `--surface-2` hover. The control radius is the existing 8px.
- The action is right-aligned under the message. It never appears for
  activity-only messages, while streaming, or for user messages.
- Success changes the label to `Copied` in `--success` for two seconds and
  announces "Copied to clipboard" through a `role="status"` node. Failure
  reads `Copy failed` in place. The label is not color-only.
- The action copies the raw text parts, including Markdown fences. Reasoning
  and tool payloads are excluded. A temporary textarea fallback covers
  non-secure origins where the async Clipboard API is unavailable.
- Mobile target: 44px. Desktop target: 28px; the control is still a full text
  button, not an icon-only affordance.

### Dictation

- One quiet `Dictate` action beside Send when the hub reports Voice
  transcription enabled, the page is a secure context, and the browser exposes
  `getUserMedia` and `MediaRecorder`. Otherwise the action is hidden; the
  Settings panel explains the requirement.
- While recording, a status row above the composer bar shows a 6px pulsing dot,
  `Recording`, and an elapsed `m:ss` timer. The action changes to `Stop` in
  `--accent`, and Send is disabled. The textarea remains editable.
- Stop changes the status to `Transcribing…`; the transcript is appended to the
  current draft with a separating space. Nothing is sent automatically.
- Errors use the existing inline alert above the composer with a `Dismiss`
  action. Microphone permission, missing device, device-in-use, network,
  disabled, unconfigured, and upstream errors have distinct human copy.
- The status row stays visible at 760px and below, where the composer hint is
  hidden. The action and Copy use 44px targets on mobile; the composer textarea
  remains 16px to avoid browser zoom.
- Privacy: audio goes from the browser to the hub and then to the configured
  OpenAI-compatible STT endpoint. The hub does not persist the audio and the
  endpoint key never reaches the browser.
- The `Permissions-Policy` response now allows `microphone=(self)` for the web
  client. The browser still asks the user for permission; third-party frames
  remain blocked.
- Limits: 25 MiB audio, 120-second client recording cap, WebM/Opus, Ogg/Opus,
  WAV, MP4/M4A, MPEG, and FLAC.

### Verification

- Copy, copied feedback, failure copy, and the screen-reader announcement were
  checked in the live chat.
- Dictation was exercised end to end with a synthetic microphone stream and a
  fake OpenAI-compatible STT endpoint: start, recording timer, Stop,
  transcribing, draft append, send gating, and Dismiss.
- Permission denial and an unreachable STT endpoint produced the expected
  inline errors.
- The Dictate action is absent when transcription is disabled.
- Dark and light themes were reviewed at 1440, 1024, 390, and 320px. No
  horizontal overflow. Copy and Dictate are 44px on mobile.
- The browser console has no runtime errors. Two advisory issues remain: the
  production Markdown renderer's lazy images without dimensions, and form
  fields without `id`/`name` (the composer textarea was given both; provider
  selects remain the existing pattern).

## Attachment and branching revision (design-v1.3)

The composer and transcript gained capability-gated attachments and branches.
No new type, spacing, radius, or color tokens were introduced.

### Attachments

- One quiet `Attach` action in the composer when `provider.capabilities.attach`
  is true. It is 11px/28px desktop and 44px mobile, using the existing
  `composer-voice` grammar. Files or images pasted into the composer
  (`Ctrl/⌘+V`) upload through the same staged-attachment path and produce the
  same chips; a paste containing files never inserts binary data into the
  textarea.
- Staged files are a wrapping row above the textarea. Each chip is an 8px
  control surface with a 12px name, an 11px tabular size, and a remove control.
  The name truncates; the chip never exceeds the composer width. The remove
  target is 44px on mobile.
- Send is enabled when there is text or at least one attachment. Attachment-only
  sends are supported. Sending is disabled while an upload is in flight.
- The composer stays within the existing card grammar: the chips are controls,
  not nested cards. No new bordered metadata rows.
- Upload is capped at 20 MB per file and five files per message. The accept
  list is images, PDF, JSON, plain text, Markdown, and CSV. Unsupported or
  oversized files produce the existing inline alert with Dismiss.
- The hub stores staged files under `<dataDir>/attachments`, expires them after
  one hour, and removes them after a successful send. The client sees only
  metadata.

### Branches and forks

- In-chat branch points render one quiet picker under the active assistant
  message, beside Copy. It is a pill: 28px arrow buttons on desktop, 44px on
  mobile, 11px count. Previous/Next are disabled at the ends rather than
  disappearing.
- Switching replaces the visible path and starts at the latest message. The
  picker updates to the new index/count. The action is disabled while switching.
- When `retry` is available, one quiet `Retry` action sits beside Copy. It
  reads `Retrying…` while the new sibling runs, then refreshes the transcript
  and picker. The old answer is never overwritten; it remains a branch sibling.
- OpenCode session-level forks live in the details panel as a single
  `Fork session` action. A forked session shows its parent reference and an
  `Open parent` action. There is no new tree screen or sidebar section.
- Capability gating: no `attach` means no upload action; no `branches` means no
  picker; no `fork` means no fork action. The API returns a capability error if
  a client calls an unsupported action.

### Verification

- Live OpenCode: uploaded `tmp-attachment.txt` (49 B), sent it with a prompt,
  saw the user message render `tmp-attachment.txt` / `text/plain`, and received
  `ORANGE` from the model. The staged file was deleted after send. The test
  session was deleted from the provider.
- Live OpenCode fork: `Fork session` opened a `(fork #1)` session with a new
  reference and the inherited history; the fork was deleted afterward.
- Fake Open WebUI: the branch fixture rendered `‹ 2 / 2 ›` under
  "Alternative two."; Previous replaced the transcript with
  "Alternative one." → "Continue alternative one." → "Answer one." and the
  picker became `‹ 1 / 2 ›`.
- Fake Open WebUI retry: Retry on "Alternative two." created a new sibling, the
  picker became `‹ 3 / 3 ›`, and the transcript showed the new reply. The old
  answers remained reachable through the picker.
- Paste: a synthetic `Ctrl+V` PNG in the live composer was intercepted, uploaded
  as `paste-test.png` (68 B), and rendered as a chip; a text-only paste was not
  intercepted. The chip was removed afterward.
- Mobile: the branch arrows and attachment remove control are 44px; the
  attachment chip fits at 390px; no horizontal overflow.
- Tests: 240 total after the attachment/branching slice. Typecheck, web/hub
  builds, and OpenAPI check pass.

## Files changed

- `apps/web/src/app/App.tsx`: chat shell, desktop session sidebar, topbar context, inline attention, details panel, date separators, error copy, focus handling, provider URL resolution, image attachments, stable activity keys, attachment proxy client, composer selection picker.
- `apps/web/src/app/markdown.ts`: provider-relative link and image resolution, OpenCode filesystem links, provider-image marking, safe image rendering, image fallbacks.
- `apps/web/src/app/urls.ts`: link, image, session-resource, and attachment URL resolver with OpenCode filesystem reads, safe-scheme, and same-origin rules.
- `apps/web/src/app/urls.test.ts`: resolver, OpenCode filesystem, and same-origin coverage.
- `apps/web/src/styles.css`: chat shell and desktop session sidebar, pinned composer, details column/overlay/sheet, inline attention, date separators, mobile composer actions, image attachments, selection picker.
- `packages/providers/src/http/resource.ts`: provider resource fetch, same-origin validation, redirect limits, size cap.
- `packages/providers/src/http/resource.test.ts`: resource proxy coverage.
- `packages/providers/src/types.ts`: provider resource method.
- `packages/providers/src/opencode/adapter.ts`: form description detail, authenticated resource fetch.
- `packages/providers/src/openwebui/adapter.ts`: image and file content normalization, authenticated resource fetch.
- `packages/hub/src/http/routes/attachments.ts`: authenticated attachment proxy and response policy.
- `packages/hub/src/app.ts`: attachment route registration.
- `packages/hub/src/app.test.ts`: proxy headers, cross-origin, and auth coverage.
- `packages/client/src/hub-client.ts`: authenticated blob fetch for attachments, session selection.
- `packages/client/src/hub-client.test.ts`: send, attachment, and selection client coverage.
- `packages/contracts/src/common.ts`: model variants in provider options.
- `packages/contracts/src/sessions.ts`: session selection input.
- `packages/contracts/src/openapi.ts`: selection route and schemas.
- `packages/hub/src/http/routes/sessions.ts`: session selection route.
- `packages/hub/src/services/session-service.ts`: provider selection pass-through and cache update.
- `packages/hub/src/providers/openwebui-adapter.test.ts`: Open WebUI model options and switching.
- `docs/openapi.yaml`: regenerated selection route and schemas.
- `packages/testing/src/fake-providers.ts`: question detail, attachment fixtures, selection endpoints, agent and model variants.
- `docs/ui-ia.md`: chat header, transcript, composer, details, mobile, and attachment rules updated to the shipped shell.
- `docs/design-lock.md`: chat shell alignment.
- `docs/visual-audit.md`: this audit and the before/after measurements.
- `docs/brand/`, `apps/web/public/`, `docs/screenshots/`: brand mark, favicons, app icons, banner, and README imagery.
- `README.md`: link to the audit and the brand banner/screenshot.

### design-v1.2 interaction slice

- `apps/web/src/app/chat-actions.ts`: message copy text, transcript append, timer formatting, and audio MIME selection.
- `apps/web/src/app/chat-actions.test.ts`: copy, append, and timer coverage.
- `apps/web/src/app/App.tsx`: copy action, hub-backed dictation, microphone error copy, recording timer, send gating, and settings copy.
- `apps/web/src/styles.css`: copy action, dictation status, voice action, screen-reader utility, and mobile targets.
- `packages/contracts/src/settings.ts`: transcription result schema.
- `packages/contracts/src/openapi.ts`: multipart transcription route and result schema.
- `packages/client/src/hub-client.ts`: multipart transcription client.
- `packages/client/src/hub-client.test.ts`: transcription request and capability-error coverage.
- `packages/hub/src/services/transcription-service.ts`: configured upstream transcription, limits, logging, and errors.
- `packages/hub/src/http/routes/transcribe.ts`: multipart audio validation and route.
- `packages/hub/src/http/limits.ts`: JSON and audio body limits and accepted audio types.
- `packages/hub/src/http/middleware/security.ts`: audio route limit and `microphone=(self)`.
- `packages/hub/src/app.ts`, `packages/hub/src/main.ts`: transcription service and route wiring.
- `packages/hub/src/app.test.ts`: success, disabled, unconfigured, oversized-exemption, failure, timeout, and microphone-policy coverage.
- `docs/openapi.yaml`: regenerated transcription route and schema.
- `docs/interaction-contract.md`: chat interaction contract.
- `docs/design.md`: ADR-012.
- `docs/design-lock.md`: design-v1.2.
- `docs/ui-ia.md`: copy and dictation rules.
- `docs/visual-audit.md`: this section.

### design-v1.4 composer reply suggestions and select sizing

- `Suggest` is one quiet composer action, shown only when the reply model is
  configured. It fetches model suggestions on demand and inserts a selected
  suggestion into the draft. It never sends, never overwrites an existing draft,
  and never runs when a chat opens.
- The hub gate still classifies `reply` / `wait` / `done`, but no state is a
  dead end: `wait` and `done` get the same four-to-six suggestion chips. The
  chips are tagged `Alt`, `Next`, `Check`, `More`, or `Ask`. The ask ranks
  behind the answer and alternative, so the likely question stays on the first
  three-chip page instead of after the plan steps.
- Suggestion chips use the existing surface, border, radius, and type tokens.
  They wrap above the textarea, mark model output with a `Suggested` label, and
  carry `Alt` / `Ask` role tags. Loading, empty, error, retry, and dismiss states
  stay inline and do not move the composer.
- The audit page exposes the gate result, MOMENT block, and rejected suggestions
  so a reviewer can see why a suggestion was skipped or removed.
- Selects use `field-sizing: content` so the composer and filter selects fit
  their current value. Full-width form selects keep their layout width.
- Mobile suggestion chips and their dismiss/retry controls use 44px targets. The
  row wraps without horizontal overflow at 320px.
- `apps/web/src/app/App.tsx`: suggestion state, gate notice, roles, generation,
  insert, loading, error, and dismiss behavior.
- `apps/web/src/styles.css`: suggestion row, chips, `Alt`/`Ask` tags, and mobile
  targets.
- `packages/ui/src/base.css`: `field-sizing: content` for selects.
- `docs/ui-ia.md`: composer suggestion rules and select sizing.

### design-v1.3 attachment and branching slice

- `packages/contracts/src/messages.ts`: attachment, branch point, branch switch, and fork schemas; attachment limits.
- `packages/contracts/src/common.ts`: `attach`, `branches`, and `fork` capabilities.
- `packages/contracts/src/openapi.ts`: attachment upload/delete, branches, fork, and multipart schemas.
- `packages/providers/src/types.ts`: provider attachment input and branch/fork adapter methods.
- `packages/providers/src/opencode/adapter.ts`: data-URI prompt files, inline file normalization, and session forks.
- `packages/providers/src/openwebui/adapter.ts`: branch listing, branch switching, retry-as-a-sibling, and read-only attachment capability.
- `packages/hub/src/services/attachment-store.ts`: staged file storage, limits, expiry, and cleanup.
- `packages/hub/src/services/session-service.ts`: attachment resolution, branch/retry service methods, and fork creation.
- `packages/hub/src/http/routes/attachments.ts`: upload and delete routes.
- `packages/hub/src/http/routes/sessions.ts`: branch, retry, and fork routes.
- `packages/hub/src/http/middleware/security.ts`: 20 MiB attachment route limit.
- `packages/hub/src/app.ts`, `packages/hub/src/main.ts`: attachment store wiring.
- `packages/client/src/hub-client.ts`: upload/delete, branches, switch, and fork methods.
- `apps/web/src/app/App.tsx`: attachment chips/upload/send, branch picker, fork/parent actions, and capability gating.
- `apps/web/src/styles.css`: attachment chips, branch picker, and mobile targets.
- `packages/hub/src/app.test.ts`: staged upload/send/cleanup, capability rejection, branch switching, retry, and fork coverage.
- `packages/hub/src/providers/opencode-live.test.ts`: attachment normalization and fork coverage.
- `packages/hub/src/providers/openwebui-adapter.test.ts`: branch listing/switch and retry coverage.
- `packages/client/src/hub-client.test.ts`: upload/branch/retry/fork client coverage.
- `packages/testing/src/fake-providers.ts`: attachment echo, branch fixture, and fork endpoint.
- `docs/openapi.yaml`: regenerated attachment/branch/fork schemas.
- `docs/interaction-contract.md`: implementation status and API details.
- `docs/design-lock.md`: design-v1.3.
- `docs/ui-ia.md`: attachment, branch, and fork rules.
- `docs/visual-audit.md`: this section.

## Transcript file preview (2026-11-12)

A session that wrote a Markdown file showed the whole document as escaped JSON
inside the collapsed activity row, and the reply named the file without any way
to read it. The fix keeps the row collapsed and makes the body readable.

- A write tool part whose input carries a path and a body renders as a file card
  inside the existing disclosure: name at 12px/600, size and path at 10px, and
  the body in a 360px scroll region. Markdown renders through the transcript
  renderer at 12px/1.55 with headings capped at 14px; other bodies render as
  preformatted text at 11px.
- The row label keeps the humanized tool name and gains the file name in the
  existing quiet meta slot. No new type, spacing, radius, or color token was
  added, and nothing leaves the collapsed activity block.
- A file mention in message prose becomes a quiet button (dashed underline,
  accent on hover, 2px focus outline) when the provider advertises `files`. It
  opens a modal preview, and so does the card's file name.
- The preview is a sheet at 16px radius with a large shadow, a pinned head and a
  scrolling body: title at 16px/600, path at 11px mono, one 32px (44px mobile)
  close control. Text sits at 720px; media sits at 960px with a 520px floor and
  a centered body. Escape and the scrim close it and focus returns to the
  mention.
- Render mode follows content type with the extension as fallback: Markdown,
  preformatted text, image, `<video controls>`, `<audio controls>`, sandboxed
  HTML frame, and PDF frame. The sandboxed HTML frame has `sandbox=""`, so an
  agent-authored page cannot run scripts or reach the app.
- The body is read live through `GET /api/v1/sessions/:ref/files`, so the
  snapshot in the transcript is never mistaken for the current file.
- Bodies over 50,000 characters are cut in the card with a note. Preview caps:
  1 MB text and Markdown, 5 MB HTML, 20 MB images, media, and PDF.
- The hub jails the path to the session directory: relative paths and absolute
  paths inside it both work (agents write the absolute form), and anything
  outside returns `400`. Missing files return `404`, providers without `files`
  return `501`. Readable types render inline; other types download.

Verification: unit coverage for the parser, the path guard, the route, and the
client method. The card sits inside `.message-aux-body`, so it inherits the
collapsed-row surfaces in both themes; the 360px region keeps long documents from
pushing the composer, and the card wraps without horizontal overflow at 320px.

### Files changed

- `apps/web/src/app/tool-files.ts`, `apps/web/src/app/tool-files.test.ts`: write-tool detection, path/body extraction, truncation, size formatting.
- `apps/web/src/app/App.tsx`: file card, row meta, preview sheet, mention handling, shared size formatter.
- `apps/web/src/app/urls.ts`: previewable mention detection.
- `apps/web/src/app/markdown.ts`: mention buttons and heading offsets.
- `apps/web/src/app/urls.ts`: `sessionRef` and `fileRead` on the resource context.
- `apps/web/src/styles.css`: file card, path, preview region, and download action.
- `packages/contracts/src/common.ts`, `packages/contracts/src/openapi.ts`: `files` capability and the session file route.
- `packages/providers/src/files.ts`, `packages/providers/src/files.test.ts`: session path normalization and rejection rules.
- `packages/providers/src/types.ts`: `readFile` adapter method and file request shape.
- `packages/providers/src/opencode/adapter.ts`: provider filesystem read through `/api/fs/read/`.
- `packages/providers/src/openwebui/adapter.ts`: `files: false`.
- `packages/hub/src/services/session-service.ts`: jailed session file reads.
- `packages/hub/src/http/routes/files.ts`, `packages/hub/src/http/resource-response.ts`: file route and shared response policy.
- `packages/hub/src/app.test.ts`: read, jail, missing path, unsupported provider, and auth coverage.
- `packages/client/src/hub-client.ts`, `packages/client/src/hub-client.test.ts`: `sessionFile` and the shared blob path.
- `packages/testing/src/fake-providers.ts`: `/api/fs/read/` fixtures.
- `docs/openapi.yaml`: regenerated.
- `docs/ui-ia.md`, `docs/design.md`, `docs/code-structure.md`, `docs/interaction-contract.md`: contract and transcript rules.

## Agent activity tiles (2026-11-14)

The activity block was an expanding list: an opened group exposed one row per
event, so a long turn became thousands of pixels of vertical scroll. It is now a
fixed-grammar wrap grid.

- **Collapsed.** One header row plus a dot stamp that flows horizontally and
  wraps naturally, so six steps are one row. Dots are 4px squares (1em at a
  4px font size) with a 1px gap, no radius, and 50% opacity so the stamp reads
  as texture rather than controls. They carry the same family/status colours
  as the tiles. The header is the disclosure button; the stamp is
  `aria-hidden`.
- **Tiles.** 49px wide at the default size (56px reference × 0.875), content
  height (~53px), 4px gap, 8px radius. One tile per step: 1.09rem icon over a
  0.625rem metric. The grid wraps and never scrolls sideways.
- **Colour.** The only category signal is a 6% `color-mix` wash of the family
  hue plus the icon in that hue. No border, no fill at rest. Hover is 12%, an
  open tile is 14% plus a 2px accent inset, and focus is the standard 2px accent
  outline. Status overrides the family: error red, running amber, live subagent
  green — the success colour means "alive" only for subagents.
- **Metrics.** One value per tile, abbreviated by `metrics.ts` to about eight
  characters (1.3k ch, exit 255, 1.5 KB, 49 hits, 1k×320). The exact number
  lives in the tooltip, the aria label, and the step panel. A step with no
  metric keeps the empty line so icons stay aligned.
- **Inline step.** Selecting a tile inserts a full-width panel on its own line
  after that row — no modal. Header: status chip, name, mono subtitle, time,
  32px close (44px mobile). Body: kind-specific blocks, 22.5rem maximum with
  its own scroll. Footer: hint plus Previous / Next. Opening scrolls the panel
  into view and suspends the transcript's bottom pin until it closes.
- **Compaction.** A transcript divider outside the grid, with the reason, input
  tokens, summary size, and an inline Show summary. It wraps to two lines below
  760px.
- **Units.** Everything in this block is rem/em; the reference tile is 3.0625rem
  wide so root font-size changes scale it.

### Files changed

- `packages/contracts/src/messages.ts`: tool `metadata`/`startedAt`/`completedAt`, and the `compaction` part.
- `packages/providers/src/opencode/adapter.ts`: tool metadata and timings, compaction messages, synthetic records still dropped from the hub transcript.
- `apps/web/src/app/activity.ts`, `activity.test.ts`: step extraction, families, status, metrics.
- `apps/web/src/app/metrics.ts`, `metrics.test.ts`: compact numbers, bytes, durations, diffs, pixels.
- `apps/web/src/app/App.tsx`: `ActivityTiles`, `StepPanel`, `StepBody`, `CompactionRow`; the old activity rows and tool disclosure are gone.
- `apps/web/src/app/Icon.tsx`: terminal, code, file, file-plus, pencil, globe, bot, image, layers, bulb.
- `apps/web/src/styles.css`: tile grid, family palette (dark and light), inline panel, compaction divider, `overflow-anchor: none` on the transcript.
- `packages/testing/src/fake-providers.ts`: shell/execute/subagent metadata, timings, and a compaction fixture.
- `packages/hub/src/app.test.ts`: metadata, timings, and compaction coverage.
- `docs/ui-ia.md`, `docs/interaction-contract.md`, `docs/design.md`, `docs/design-lock.md`: rules.

## Background work (2026-11-14)

Background shells and subagents outlive the turn that starts them, so they get
their own surfaces instead of being buried in the activity grid.

- **Shell rows.** A `shell` message renders as a full-width transcript row:
  16px terminal icon, `Background shell` at 12px, the command in mono at 10px
  with ellipsis, a status pill (`running` amber, `exit N` red when non-zero),
  elapsed time, and one Show output action. Output expands into the same
  14rem mono block used elsewhere. The row is separate from the activity grid.
- **Details → Background.** Lists only live work for the open session: running
  background shells and running subagents. Each row carries an icon, type
  label, command or agent, a running pill, elapsed time, and Open session for
  subagents. The section is hidden when nothing is live.
- **Subagent liveness.** A background subagent's launch tool call completes
  immediately, so its tool status is `completed` while the child session keeps
  running. The tile takes its status from the child session's current status,
  never the launch metadata, which keeps the launch-time `running` value
  forever.
- **Data.** OpenCode's `shell` messages (`shellID`, `command`, `status`, `exit`,
  `output`, background metadata, timings) map to a transcript `shell` part.


## Background indicator and root scope (2026-11-14)

- Superseded by **design-v1.5** below: the chip is now part of an in-flow
  composer status row, and the session list is a tree.
- A subagent's status is resolved from its child session, not the launch tool
  metadata. The metadata keeps its launch-time `running` value forever, which
  made every historical subagent look live in the Background section.
- Sessions no longer default to a roots-only list; `All` is the tree and
  `Root` is a strict filter.

## Subagent tree and composer status (2026-11-15)

The session list was a flat feed. Root sessions and subagents shared one column,
so a child read as a peer, and a parent with 27 subagents produced 27 unrelated
rows. The background chip was also a second absolute pill above the composer,
which could overlap the Jump to latest action at narrow widths. Both were
structure problems, not styling problems.

- **Tree.** Root rows keep the full card width. A parent with children shows
  `N subagents` (and `N running`) in the existing 11px meta line. Children
  indent 16px with a quiet 1px rail and the 10px `SUBAGENT` tag; no new type
  size, colour, or radius. A parent is ordered by the newest update in its
  branch, so a live child lifts the family.
- **Disclosure on the right.** A chevron sits in a reserved trailing area of
  the parent card: 32px on desktop and 44px on mobile. It is a sibling of the
  session button, never a nested button. The card reserves 44px/48px trailing
  padding so time and status stay clear. The chevron rotates 90°, keeps the
  standard 2px accent focus ring, and the rest of the card still opens the
  parent.
- **Why not a left gutter.** A left gutter on every row shifted the whole list
  and cost 44px of title width at 390px. Root rows must align with the page
  gutter; children are the only rows that indent.
- **Scopes.** `All` is the tree, `Root` is roots only with child counts, and
  `Subagents` is the flat inspection list. An orphan child (parent outside the
  loaded page) stays visible under a quiet uppercase section label.
- **Sidebar.** The same tree inside the sidebar's day groups. The active
  session's parent auto-expands; a family is grouped under the parent's day.
  The sidebar keeps its compact 2px row gap and 16px child indent.
- **Composer status.** The background chip and Jump to latest are one in-flow
  flex row above the composer, aligned to the composer width. The row wraps;
  the chip truncates with ellipsis; the jump stays right. No absolute
  positioning, no overlap, no extra scrim. The chip label names the work:
  `1 subagent running`, `1 shell running`, or `N running`.
- **Responsive.** Verified at 1440, 1024, 390, and 320 in both themes. At 390
  root cards start at 33px, children at 50px, and the parent chevron sits in
  the 44px trailing area. At 320 the status row stays above the composer and
  wraps without horizontal overflow.
- **Accessibility.** The disclosure has `aria-expanded` and `aria-controls`;
  the child group is labelled `Subagents of <parent>`; child aria labels read
  `subagent of <parent>`. The parent and child cards keep their normal session
  button and status semantics.
- **Files.** `apps/web/src/app/session-tree.ts` (pure tree/filter),
  `SessionRow.tsx`, `SessionTree.tsx`, `App.tsx` mounts, `styles.css` tree and
  composer status rules, `session-tree.test.ts`.

## Question choice detail (2026-11-15)

The hub rendered a provider question as a native `<select>` with a field label
and no option copy. OpenCode sends a question, a field label, three option
descriptions, and a custom answer; the select could only show three labels.

- **Field grammar.** The field title is a 10px uppercase label (`TUI
  DEPENDENCIES`); the field description is the 14px/500 question
  (`How should the TUI handle terminal input?`); `Select one answer` is the
  11px hint. This separates the provider's label from its question without a
  new type role.
- **Option rows.** Each option is a 1px-bordered control with an 8px radius,
  8px/12px padding, a 16px radio, the label at 14px/500, the description at
  12px/1.5, and a 10px numbered index in a 4px-radius badge. The selected row
  uses the accent border plus the 2px accent inset. The rows read as choices,
  not as another layer of cards.
- **Custom answer.** `Type your own answer…` is the last row; selecting it
  reveals a 14px text input inside the row. The radio remains the selection
  control; the value is the text. Submit is disabled until the text is
  non-empty.
- **Required.** The Submit action is disabled until every required field has a
  value. OpenCode's visible fields default to required unless the provider says
  otherwise.
- **Question vs assistant text.** The field description replaces the previous
  fallback to the latest assistant question. The transcript above the card
  still carries the assistant's framing, so the card does not repeat it.
- **Files.** `packages/contracts/src/attention.ts`,
  `packages/providers/src/opencode/adapter.ts`, `apps/web/src/app/App.tsx`
  (`AttentionChoiceField`), `apps/web/src/styles.css`.

## Jump lane (2026-11-25)

The jump pill used to be absolutely positioned over the transcript's
bottom-right. At 320px it could cover a permission card's action row; at
1440px it could cover inline media controls. It now has a reserved lane inside
the transcript frame, below the scroll area and above the composer.

- **Lane.** A 1px `--border-subtle` rule separates the scroll area from a
  4px-padded footer. The pill is right-aligned with the 16px desktop / 12px
  mobile gutter. Desktop uses the 32px pill; mobile uses the 44px target.
- **Stability.** The lane is present whenever the transcript is scrollable, not
  only while the pill is visible. The pill still fades and lifts with opacity
  and transform, and when the reader is at the bottom it is inert,
  `aria-hidden`, and removed from the tab order; the lane clears its top border
  and stays in place. Scrolling therefore never moves the composer or reflows
  the transcript.
- **Space.** The panel's bottom padding drops from 48px to 16px because the
  pill no longer needs to be kept clear of content. The lane takes 41px on
  desktop and 53px on mobile from the scroll viewport; that is the deliberate
  cost of never covering a message, media, or action row.
- **Verified.** At 1440, 1024, 390, and 320px in both themes, the lane's top
  edge meets the panel's bottom edge, the pill stays inside the lane, the
  composer does not move between the pill states, and there is no horizontal
  overflow. The chat e2e measures the geometry and the accessibility e2e keeps
  the hidden pill out of the tab order.

## Answered questions in the transcript (2026-11-25)

Provider question tools keep the selected answer on the tool call
(`metadata.answers`), but the transcript grouped that call into the collapsed
Agent activity block. Once the inline attention card resolved, the answer was
no longer visible. The completed `question` tool now renders as a read-only
card in the place the tool ran.

- **Grammar.** The card is a 1px `--border` surface with a 2px accent inset and
  the 12px card radius. The top row carries the existing `Question` badge,
  `Answered` at 11px muted, and the answer time at 11px faint with tabular
  figures. The provider's short header is 10px uppercase; the prompt is
  14px/500. The answer sits in a `surface-2` inset under a 10px `ANSWER` or
  `SELECTED` label.
- **Single and multiple.** One answer is a single line with `pre-wrap`. A
  multi-select answer is a bulleted list. A tool call with several questions
  separates them with a 1px `--border-subtle` rule; each keeps its own header,
  prompt, and answer. A question with no recorded answer reads `No answer
  recorded` rather than showing an empty inset.
- **Placement.** The card stays in provider part order, after the assistant
  text that introduced the question and before the next activity run. It is
  not appended to the end of the transcript and is not interactive. Pending
  questions still use the inline form; other tools still use the activity
  block.
- **Source.** `apps/web/src/app/question-answer.ts` normalizes `questions`
  arrays, a single `question` object, nested or flat answer arrays, and
  multi-select answers. `messageSegments` and `isActivityMessage` treat only an
  answered question as content, so a question-only message is not swallowed by
  the activity group.
- **Files.** `apps/web/src/app/question-answer.ts`,
  `apps/web/src/app/activity.ts`, `apps/web/src/app/App.tsx`,
  `apps/web/src/styles.css`, `apps/web/src/app/question-answer.test.ts`,
  `tests/e2e/chat.e2e.ts`. No new type role, spacing step, or radius.

## Prototype resync (2026-11-25)

The static prototype had drifted from the shipped shell. This pass brings it
back to design-v1.50 without changing the product.

- **Chat.** The transcript no longer repeats the session title; the topbar
  remains the only `h1`. The composer placeholder is the static `Reply…`. A
  fenced `sh` block demonstrates the 28px language/Copy header, and Copy
  reports success on the button and in the live toast.
- **Mobile composer.** Below 760px the selects and direct Undo are hidden; a
  `build · model` context chip and a `⋯` toggle replace them. The sheet keeps
  Undo, Attach, and Voice available as 44px rows, so Undo is no longer simply
  missing.
- **Overview.** The unrelated session-details column and session sidebar are
  gone, the content field is 1320px, and the usage table becomes stacked rows
  with `Sessions`/`Tokens`/`Cost` labels below 1100px instead of clipping the
  cost column at 320px.
- **Sessions.** The duplicate status pill is gone; the status dot remains and
  the table has Session, Provider, Project, and Updated columns. New session is
  an inline panel above the table, not a modal. On mobile the panel replaces
  the session list and returns to it on close.
- **Providers.** The machine address and version sit in `.provider-machine` and
  are hidden at 480px and below, leaving the provider name without an orphaned
  separator.
- **Verification.** The prototype was reviewed at 1440, 1024, 390, and 320px in
  both themes across overview, inbox, sessions, chat, details, providers,
  settings, search, and the new-session panel: no horizontal overflow and no
  console errors. The session and inbox screenshots were regenerated and the
  brand manifest refreshed.

## P2 polish (2026-11-25)

- **Fieldset.** `.attention-field` now resets `border`, `margin`, and `padding`
  to zero. The native groove border around question options is gone; the 10px
  uppercase legend remains the field title and the option rows keep their own
  borders. The accessibility e2e measures a zero-width, `none` border and zero
  padding/margin.
- **Inline media.** Markdown `<video>` is block-level, full width up to 720px,
  and capped at 480px high with the 8px control radius; Markdown `<audio>` is
  full width up to 480px. Both get the 8px vertical rhythm. The chat e2e injects
  a relative video and confirms it stays inside the 320px message column.
- **Undo.** The banner's `Show prompt` action is hidden while the draft already
  equals the restored prompt, so it does not offer text that is already on
  screen; a prompt with attachments still exposes it. The mobile composer menu
  carries the disabled reason as visible 10px helper text. The file-restore
  confirmation is a plain group (no modal alertdialog semantics), cancels on
  Escape, and returns focus to the `Restore files` button that opened it.
- **Inbox New session.** The Inbox toolbar now has the same page-level
  **New session** action as Sessions. It opens the inline panel on
  `/sessions?new=1`; the Inbox no longer lacks a creation path at 390px. The
  mobile IA now says page-level action, not floating button.
- **Files.** `apps/web/src/app/App.tsx`, `apps/web/src/styles.css`,
  `tests/e2e/chat.e2e.ts`, `tests/e2e/accessibility.e2e.ts`,
  `docs/ui-ia.md`. No new type role, spacing step, radius, or colour.

## Message delivery and queue (2026-11-15)

Steer already lived in the composer as a send label. Queue added a second
delivery mode, so the composer needed an explicit choice and a place for
messages that the provider has not delivered yet.

- **Toggle grammar.** `Steer` and `Queue` share one 28px pill control with a
  1px border and a 2px inner padding: a control, not two more chips. The active
  option uses `--accent` with `--on-accent`; the inactive option stays muted.
  The accent marks the current delivery, not a provider identity.
- **Placement.** The toggle leads the existing in-flow composer status row and
  only renders while the turn runs. It does not displace the background chip or
  Jump to latest, and the row already wraps at 320px.
- **Queue tray.** The tray is a surface panel above the composer input: 1px
  border, 8px radius, 8px padding, `Queued` at 10px/700 with a tabular count,
  message text at 11px/1.5, and quiet text actions. It is not a transcript row
  and it is not a card per message. The list caps at 24vh and scrolls; long text
  breaks with `overflow-wrap: anywhere`.
- **Primary action.** Send follows the toggle and reads `Steer` or `Queue`.
  Interrupt stays the only other action while running, so the bar keeps one
  filled control.
- **Contrast.** The active option is `--on-accent` on `--accent`, matching the
  primary button pair. Inactive options use `--muted` at 11px, which clears the
  4.5:1 floor on `--surface-2`. Remove uses `--muted` and turns `--text` on
  hover.
- **Targets.** Desktop toggle options are 28px and tray actions 28px with the
  row providing the hit area. At 760px and below the options are 32px and the
  tray actions are 44px; Remove is a 44px square.
- **States.** `aria-pressed` marks the delivery choice, the tray is labelled
  `Queued messages`, and the send action names Steer or Queue. Provider failure
  to read the tray shows inline `--danger` text without replacing the list.
- **Files.** `apps/web/src/app/App.tsx`, `apps/web/src/styles.css`,
  `docs/ui-ia.md`, `docs/interaction-contract.md`.

## Read-only composer (2026-12-13)

- A foreign-origin session replaces the composer form with one compact bar: a
  14px lock glyph, bold `Read-only`, the owning origin, and `Reply there to
  continue.` The bar uses `--surface`, `--border-subtle`, 8px radius, 8/12
  padding, and 11px/1.5 text. No textarea, disabled button row, attachment
  control, or draft surface remains.
- The bar is a polite status, not an alert. At 390px the sentence wraps inside
  the bar with no horizontal overflow; the transcript gains the height the
  composer used to occupy. The chat e2e intercepts a Hermes session as
  `origin: telegram, readOnly: true` and asserts the composer form and textarea
  are absent, the note names Telegram, and the reply hint is present.

## Composer delivery revision (2026-11-15)

The v1.7 delivery toggle sat in the status row, up to the full composer width
away from the send action it changed, and the tray's `Steer now` collided with
the toggle's `Steer`. This revision supersedes that control.

- **One send meaning.** `Steer | Queue` is removed. While a turn runs, Send is
  always **Steer**, and the hint names steer. Delivery is no longer a mode the
  user has to read before every send.
- **Adjacent queue action.** A quiet `Queue` text action sits directly left of
  Send, between Interrupt and the primary button. It only renders while the
  turn runs, only when both deliveries are supported, and disables with an
  empty draft. It is 28px on desktop and 44px on mobile like the other quiet
  composer actions.
- **One-line queue summary.** The tray collapses to a 32px row (44px on
  mobile): a 10px uppercase `QUEUED`, a tabular count, the first message at
  11px with an ellipsis, and a 14px chevron that rotates when expanded. The
  expanded list sits under a 1px divider, caps at 24vh, and carries `Send now`
  and Remove at 28px desktop / 44px mobile. The summary hover uses
  `surface-3`; the focus outline is inset so it stays inside the border.
- **Feedback and naming.** `Send now` replaces the ambiguous `Steer now`, so
  only the send action is called Steer. A polite status region announces the
  queued count when it changes. Remove keeps the accessible name `Remove
  queued message`.
- **Mobile bar.** At 760px and below the bar stacks into a context row and an
  actions row. `Attach` stays visible; `Suggest` and `Dictate` move to a `⋯`
  disclosure anchored to the actions row; Interrupt reads `Stop`; Send remains
  the 32px icon. At 320px this removes the clipped send action and lets both
  selects show their values on the full-width row. The 200px select cap keeps
  the model readable at 390px.
- **Disclosure behavior.** The `⋯` menu closes on Escape, outside pointer, or
  selection. Escape returns focus to the toggle. The queue summary expands in
  place and drops its preview while open so the first message is not repeated.
- **Contrast.** Summary preview and count use `--muted` at 11px on
  `--surface-2`; the label uses `--faint` at 10px/700. Both clear 4.5:1 in dark
  and light. The chevron is decorative.
- **Files.** `apps/web/src/app/App.tsx`, `apps/web/src/styles.css`,
  `tests/e2e/chat.e2e.ts`, `docs/ui-ia.md`, `docs/interaction-contract.md`.

## Composer one-row revision (2026-11-15)

The v1.8 mobile bar stacked the context selects above the actions and moved
`Suggest` into the overflow. That cost about 36px of permanent height and one
tap on a common action. This revision supersedes the mobile bar.

- **Height audit.** The v1.8 composer measured about 172px: 24px padding,
  64px two-line draft, 32px context row, 8px gap, 44px actions. The one-row
  revision is about 112px: 16px padding, 44px one-line draft, 8px bar padding,
  44px row.
- **Action order.** `Suggest` and `Attach` are inline quiet actions; Send is
  the only accent control. Interrupt becomes a 32px stop square. `Dictate` and
  `Queue` move to the `⋯` menu. The `⋯`, stop, and send controls form one
  32px square cluster with 4px gaps; the text actions keep 44px hit areas. At 360px and below, `Attach` joins the menu only while
  running, keeping the row at five controls.
- **Context chip.** A 60px pill shows the agent (or the model when no agent is
  set) with an ellipsis. It is 44px on mobile, uses the pill radius and a
  subtle border, and carries the full `Model and agent: …` name.
- **Sheet.** A bottom sheet with a 16px top radius, a 16px title, a 44px close
  target, 10px uppercase field labels, 44px native selects at 16px, and a
  pinned footer. The scrim is `#0000006b`; Escape and the scrim close, Tab is
  trapped, and focus returns to the chip. It is the same sheet grammar as the
  details and file preview surfaces.
- **Draft.** The mobile textarea starts at one line (44px) and grows to 180px
  from `scrollHeight`. Desktop keeps the two-line 56px minimum. Mobile composer
  padding drops to 8px and the row gap to 4px.
- **Files.** `apps/web/src/app/App.tsx`, `apps/web/src/styles.css`,
  `tests/e2e/chat.e2e.ts`, `docs/ui-ia.md`.

## Diagram rendering (2026-11-15)

> Superseded 2026-12-12: diagrams now fit the message column and open in the
> full-screen viewer. The natural-size scroll described below is historical.
> See [Media, diagrams, and tables](#media-diagrams-and-tables-2026-12-12).

Assistant answers sometimes include Mermaid flowcharts. They now render as diagrams
instead of raw fences, without changing the transcript hierarchy.

- **Natural size, not fit-to-width.** A 1976px flowchart squeezed into a 700px
  message turns 16px labels into ~6px text. The diagram panel keeps the SVG at
  its natural width and scrolls horizontally inside the message. A 10px faint
  `Scroll to see the full diagram` hint appears only when the SVG is wider than
  the panel.
- **Surface.** The diagram uses the existing `surface-2` panel, 12px padding,
  8px radius, 12px vertical margin, and the current `surface-3` node fill,
  border, text, and line tokens. No new color, radius, type, or spacing token
  was added.
- **Theme.** Mermaid is initialized from the resolved CSS tokens for the active
  theme. Switching dark/light re-renders visible diagrams; the source is kept in
  a hidden block for that re-render.
- **Safety.** Mermaid runs with `securityLevel: "strict"` and HTML labels off.
  The generated SVG is sanitized with DOMPurify's SVG profile before insertion.
  Click handlers and raw HTML labels are not admitted.
- **Loading and failure.** The source fence stays visible until the SVG is
  ready, and remains as the fallback when parsing fails. Rendering waits 250ms
  for streaming to pause. Mermaid is a lazy dynamic import, so the main bundle
  is unchanged when a session has no diagrams.
- **Files.** `apps/web/src/app/mermaid.ts`, `markdown.ts`, `App.tsx`,
  `styles.css`, `apps/web/package.json`.

## Lineage tree (2026-11-16, revised 2026-11-29)

- Rows indent 16px per fork depth inside the details panel. A solid elbow
  connects each row to the parent rail. Each child draws its own rail segment,
  so the last segment stops at the last child's center and turns right into an
  L instead of continuing downward; the rail is never painted over.
- The current row uses the existing active grammar: raised surface, strong
  border, 2px accent inset.
- The root row shows `root · project`. Fork rows use a 14px branch icon and
  12px/500 title; subagent rows use a 12px bot icon and 11px/400 title, no
  depth. No type badges. The subagent glyph keeps the full 1.9 stroke weight
  and the `--muted` ink so it stays legible at 12px without growing the row.
- Subagent rows sit behind a 10px uppercase `SUBAGENTS n` group header with a
  chevron. Groups start collapsed; the group containing the current session is
  expanded. Expanding reveals an inset child list on a lighter rail
  (`--border`) that ends in an L into its last row.
- The subagent row is 28px tall (40px on mobile); the fork and group-header rows
  are 32px and 28px (44px and 40px on mobile), so the subagent stays shorter
  without losing the tap target.
- Focus rings use the standard 2px accent outline with a 2px offset. Child rows
  use a 6px optical gap, two steps below the 8px scale, leaving 2px clearance
  from the neighboring row while keeping the tree compact.
- The section header carries the count and the word `partial` when capped.

## Transcript loading states (2026-11-18)

- The transcript skeleton uses three message-shaped rows of `surface-2` bars at
  the reading-column width, with the existing 4px radius and no borders. It is
  decorative, `aria-hidden`, and pulses only under
  `prefers-reduced-motion: no-preference`.
- The false-empty bug is recorded here as the rationale: the empty state
  claimed "no messages" while the first page was still loading, and a failed
  first prompt navigated into that state. Loading, waiting, error, and empty are
  now mutually exclusive.
- Copy: waiting reads "The agent is running, but no messages have been written
  yet." with Retry; empty keeps the first-prompt half only when the provider can
  send.
- Reviewed at 1440, 1024, 390, and 320px in both themes; no new tokens.

## Local data and export (2026-11-16)

- Local data is one Settings panel with four rows. Each row is name and count
  on the left, a retention select and Clear on the right; the cache keeps its
  toggle, keep-for days, and session cap because those are its controls.
- Destructive scope gets a second click: `Clear all local data` becomes
  `Confirm clear all local data` plus `Cancel`.
- Export is two text links under a `Data` heading in details, not another
  button in the pinned action bar. Format is the choice.
- Numbers and sizes use tabular figures; nothing new in the palette.

## Overview usage (2026-11-16)

- The default destination is renamed Overview; the route does not change. The
  phase-0 hero is removed because it carried a second 20px heading (the chat
  document title owns `--text-xl`) and repeated roadmap copy that had gone
  stale. Runtime status cards, the provider panel, the event stream, and diagnostics
  stay, after the usage report.
- Usage is a table above 1100px and stacked rows below. Group, sessions,
  tokens, and cost align right with tabular numerals in the sans family; the
  mono family stays reserved for references, paths, and endpoints.
- Unreported figures are em dashes. The count note names how many sessions
  reported nothing, so a provider that reports nothing never reads as free.
- The `Reported total` row is 600 weight with a stronger top border; every
  other row separates on `--border-subtle`.
- The group-by control reuses the filter chip row. No Collapse control: the
  panel lives on its own screen, so hiding it would only add chrome.
- Reviewed at 1440, 1024, 390, and 320px in both themes; no overflow, no
  console errors. The bottom bar keeps five items.

## Message search (2026-11-16)

- Results are a flat list of rows inside one panel, not cards. Rows separate on
  `--border-subtle` and the whole row is the click target, matching the session
  list grammar.
- A match is marked with the accent at 24% behind unchanged `--text`. No second
  accent, no underline; the mark is the only colour in the row.
- Metadata stays quiet: title at 14px/600, provider and role at 11px muted,
  time at 10px mono with tabular figures, snippet at 14px with the 1.5 UI line
  height.
- The scope control reuses the filter chip row and sits above Provider, so the
  three filter groups keep source order when they wrap.

## Notification focus (2026-11-15)

- A notification deep link scrolls the matching inline attention card into
  view and outlines it with the existing 2px accent. The card is not moved into
  a sheet or a new surface; it keeps the inline grammar and stays the action
  target.
- The outline is transient only in the sense that it follows the query param.
  It does not replace the card's blocking or focused states.

## Notification settings (2026-11-15)

- Routing uses the existing form grid: one full-width select per attention
  type, a digest window, and quiet-hours time fields. Selects never clip at
  320px.
- Device rows are one line at desktop and stack at 760px and below. Revoke is
  secondary; enable is the only primary action in the panel.
- The permission state is a metadata badge (`ALLOWED`, `NOT ASKED`, `BLOCKED`),
  not a status dot. It never borrows a provider hue.

## Offline and queued sends (2026-11-15)

- The queued count is a quiet topbar chip: text color, strong border, no amber.
  It must not compete with the attention marker.
- The offline line and the composer offline note are 11px muted text, not
  alerts. They state what will happen; they do not block the composer.
- A queued row keeps the normal user-message anatomy and adds one muted status
  line with Discard. It uses no new color or icon.

## Automation (2026-11-15)

- Run decisions use the existing pill geometry and semantic colors: acted
  success, escalated warning, failed danger, dry run and skipped neutral. No
  provider hue is used for policy state.
- The panel reuses the device-list row, the form-action cluster, and the 44px
  mobile targets. Watchers and approvals stack below 760px.

## Automation approvals in the Inbox (2026-11-15)

- Automation approvals reuse the Inbox group header and approval card. The
  detail line carries `watcherID · reason`; Approve is primary, Deny is danger,
  and both use the existing 44px mobile target.
- The card is not a new attention type visually; it reads as an approval and
  counts toward the same Inbox badge.

## Always-allow shapes (2026-11-15)

- **Always allow** is a quiet secondary action on an approval, not a third
  primary. Selecting it replaces the row with `Confirm always` and `Cancel`;
  the standing permission never lands on the first click.
- Remembered shapes use the same automation list row: selected label as the
  name, watcher/kind/uses/options as the meta line, Revoke as the only action.


## Transcript scroll affordances (2026-11-15)

The jump lived in a composer status row gated by `!atBottom`, so crossing the
80px threshold mounted a ~52px row and moved the composer. `jumpToLatest` also
set `atBottom(true)` before the smooth scroll, removing the row mid-animation.
The transcript hard-cut at its top and bottom with no overflow cue.

- **Frame split.** `.chat-transcript` now owns the border, radius, background,
  and shadow; `.chat-panel` is the scroll container and owns the mask. Masking
  the panel directly would also fade its 1px frame and rounded corners. The
  message DOM is unchanged; the wrapper is the minimum needed to keep the frame
  and anchor an absolutely positioned jump.
- **Mask.** A 24px `mask-image` gradient at an overflowing edge, 0 at the true
  ends. The length uses registered `<length>` properties so it eases over
  180ms. Scroll and resize updates are rAF-coalesced; the mask never changes
  layout. The panel frame stays crisp.
- **Floating jump.** 32px desktop / 44px mobile, bottom-right, 16px/12px inset.
  Opacity plus an 8px translate, with pointer events, tabIndex, and
  `aria-hidden` paired. It hides at a 2px true-bottom check, not the 80px
  autoscroll threshold, and remains visible while the smooth scroll finishes.
- **Background row.** Live shells and subagents are content: one quiet pill at
  the end of the transcript, after messages and attention cards. It opens
  Details, scrolls with the transcript, and removes the composer status row
  entirely. The queue tray stays in flow because it is user content.
- **Proof.** On the live session the composer top stayed at 804px at top,
  middle, and bottom; the jump went from opacity 1 to 0; the mask went from
  24/24 to 24/0 to 0/24. On the fake session with a live background shell, the
  `1 shell running` row was inside `.chat-panel`, and the composer did not move.
- **Files.** `apps/web/src/app/App.tsx`, `apps/web/src/styles.css`,
  `docs/prototypes/scroll-fade.html`, `docs/ui-ia.md`,
  `docs/interaction-contract.md`.

## Audit batch one: targets and measure (2026-11-15)

The typography and iconography audits found functional overlap in the mobile
composer and a lost reading measure. This pass fixes the first, highest-impact
group.

- **Hit areas.** The `⋯`, Stop, and Send cluster used 32px visuals with `-6px`
  pseudo targets and 4px gaps, so adjacent boxes overlapped by 8px. A tap on the
  right edge of `⋯` could hit Stop; the right edge of Stop could hit Send. The
  cluster is now three actual 44×44 controls with no expansion. Measured at
  320/390/421px: all three are 44×44 and their right/left edges do not cross.
- **Chip.** The context chip is 64px at 360px and below and 96px above. The
  visible label is the agent, or `Model` when no agent is set; the full pair
  stays in the accessible name and the sheet. This removes the `Deep…` model
  fallback.
- **Attach.** Inline above 420px, in `⋯` while running at 361–420px, and in `⋯`
  at all states at 360px and below. The 390 and 320 running rows measure 292px
  and 268px of content, inside their 342px and 296px bars.
- **Jump name.** The button no longer has an `aria-label` that contradicts the
  visible `Input needed` state; the visible text is the accessible name.
- **Targets.** Suggestion Dismiss and queue Remove are 32px desktop and 44px
  mobile, not 20×28 and 16×28.
- **Reading column.** Transcript children are capped at 728px inside the
  panel. The 920px panel frame remains; the right gutter holds the floating
  jump. A constant 48px bottom inset keeps the jump off the last line on
  narrower panels.
- **Details values.** `.detail strong` is 500 with tabular figures. Created,
  Updated, Cost, and Tokens are sans; references and endpoints remain mono.
  `font-synthesis: none` prevents Plex Mono faux bold.
- **Mobile inputs.** Question fields and the custom answer input join the 16px
  mobile text rule.
- **Rendering.** `font-synthesis: none` and `text-size-adjust: 100%` are set on
  the root.
- **Proof.** Details values measured: Created Inter 500, Session reference Plex
  Mono 500, Agent Inter 500. The scroll e2e test asserts the 728px measure, the
  visible-text jump name, the mask classes, and the fixed composer. The new
  composer e2e test asserts three 44px controls with no overlap.
- **Files.** `apps/web/src/app/App.tsx`, `apps/web/src/styles.css`,
  `packages/ui/src/base.css`, `tests/e2e/chat.e2e.ts`, `docs/ui-ia.md`,
  `docs/design-lock.md`.

## Audit batch two: icon grid and type roles (2026-11-15)

The iconography and typography audits found that a few controls still drew
their own glyphs or SVG and that 10/11/12px roles had drifted. This pass
consolidates both.

- **One icon grid.** `arrow-up`, `arrow-down`, and `ellipsis` were added to
  `Icon.tsx`. The composer Send arrow, the jump-pill arrow, the composer `⋯`,
  suggestion Dismiss, queue Remove, and the session disclosure now use the
  shared 1.7px-stroke set. The old Send SVG was a 16px viewBox with a 1.8px
  stroke; it was the only control off the grid.
- **Send and jump.** Send renders the same 16px arrow at all widths. The jump
  pill keeps `Input needed` / `Jump to latest` as its visible, accessible name
  and appends a 14px down arrow.
- **Size roles.** `.btn.small` is 12px. The second `.form-note` rule no longer
  drops notes to 11px. Question option descriptions are 12px. Background shell
  run titles are 12px and their status pills 11px. Message role times are 11px
  while the uppercase role label stays 10px. Markdown headings cap at 16/14px,
  so a document heading no longer matches the 20px page title.
- **Search.** The search input is 14px on desktop and 16px on mobile; it was
  18px on both.
- **Labels.** Detail and section labels moved from `faint` to `muted`; faint is
  now reserved for timestamps and hints. The uppercase tracking scale collapses
  to 0.06em and 0.08em.
- **Session state.** Rows render one status dot. The optional status pill was a
  second encoding of the same state and was removed; the accessible name still
  includes the status word.
- **Provider identity.** The Providers screen tints the 30px mark with the
  existing `--opencode` and `--openwebui` accents. Session lists and inbox cards
  stay neutral, which is what the contract already specified but did not
  implement.
- **Navigation.** Rail labels ellipsize inside the 64px rail; `Overview`
  previously overflowed its 42px content box. The active rail mark uses the
  accent, matching the bottom navigation. The attention badge is clamped to
  30px and moved in 2px so a three-digit count stays inside the rail item. In
  chat the theme toggle hides at 420px and below, giving the 320px title more
  room. Theme buttons now name the outcome, not the mechanism.
- **Panel heads.** New session and the provider form use the shared close icon
  with `Close new session` / `Close provider form`, matching details, preview,
  the context sheet, and activity steps.
- **Proof.** Typecheck, 721 unit tests, and 46 e2e tests pass. The composer e2e
  test now asserts SVG Send/More, no text in `⋯`, and the hidden chat theme
  toggle at 390px. Screenshots were reviewed at 1440, 390, and 320px in both
  dark and light themes.
- **Follow-ups.** The page-level balance questions remain: unused right field on
  list pages, Inbox row width, the duplicated chat title, and the 728px measure
  when details is open.

## Layout revision: use the wide field (2026-11-15)

The remaining audit findings were page-level: list pages stopped at 1120px,
leaving about 280px unused at 1440px; the chat repeated the title in the
transcript; and the 728px measure still produced about 104 characters per line.
This pass spends the space on the content already on the page.

- **Content field.** `.page` is `min(1320px, 100%)`. The 24px gutter is
  unchanged and the field stays left-aligned.
- **Sessions table.** At 1100px and above the page row is a five-column grid:
  dot, title, provider, project and agent, time. At 1440px the provider column
  starts at 729px and time sits at the far right, so the row reads as a table
  instead of a title followed by a wide empty field. The 300px chat sidebar
  keeps the stacked layout because its rows are too narrow for columns.
- **Inbox.** At 1200px and above groups are two-column grids with
  `align-items: start`. A blocking card is half-width, like any other card, and
  keeps priority through order and the amber edge. This avoids 1272px-wide
  question forms and roughly halves the page length.
- **Providers.** At 1100px and above the provider list and diagnostics sit side
  by side (1.45fr / 1fr). Diagnostics reflows to two columns in its 512px panel.
- **Search.** At 1100px and above the input, provider filter, and status filter
  share one wrapping toolbar. The input caps at 640px instead of spanning the
  whole page.
- **One title.** The transcript's 20px `h2` was removed. The topbar `h1` is the
  only page title, satisfying the design contract. The transcript now opens
  with a 11px context strip (project, agent, model, status) and a subtle rule.
- **Measure.** The transcript and composer cap at 672px, so the about-640px
  reading column fills the panel instead of leaving an 88px strip inside it.
  Measured on the fixture transcript: 640px at 14px Inter is about 88
  characters, down from about 104.
- **Proof.** The chat e2e asserts the 640px measure and keeps one `h1` in the
  view; the fork test now reads the topbar title. Screenshots were reviewed at
  1440, 1024, 390, and 320px in the dark theme, and the earlier icon and type
  checks still hold. No horizontal overflow at 320px; the page scroller and
  every session row report `scrollWidth === clientWidth`.
- **Not changed.** Routes, navigation order, the mobile bottom bar, the composer
  controls, the details panel breakpoints, and the type scale.


## Mobile collision audit (2026-11-15)

A 390/320px pass found two headers where a side action competed with wrapping
content, plus one tight row rhythm.

- **Session scope.** The `All`/`Root`/`Subagents` group was inline without a
  flex container. On mobile it wrapped into two rows beside the summary, and the
  summary's `newest first` text sat under the chips. The head now stacks at
  760px and below and the chips form one 32px row at 390px. The new e2e test
  asserts the scope top is below the summary and all chip tops match.
- **Inbox toolbar.** At 420px and below the chips occupy the full width and
  Refresh moves to its own row. At 390px the chips take two rows and Refresh one;
  at 320px the chips take two rows and Refresh one. Nothing overlaps.
- **Providers head.** The provider description no longer shares a row with
  `+ Add` and `Recheck` on mobile; the actions move below the copy.
- **Session rows.** A parent row's title, `N subagents`, and provider/project
  lines were separated by 2px. They now use the 4px space step, so a three-line
  parent row reads as a stack rather than a block.
- **Kept as designed.** Search status chips still wrap under their label below
  420px, per the filter rule. The 44px topbar theme button keeps its 44px target
  inside the 52px bar. The details sheet keeps its pinned footer and 12px bottom
  breathing room.
## Accessibility pass: headings, filters, and modal focus (2026-11-15)

A semantics-only pass. Routes, hierarchy, copy, spacing, color, and focus rings
are unchanged; the fixes are ARIA state, element choice, and focus handling.

- **One `h1` per view.** The transcript rendered Markdown without the heading
  offset, so a message that started with `#` produced a second `h1` beside the
  topbar title. Message prose, reasoning, and subagent task text now shift
  headings down one level, matching the compaction summary, file card, and file
  preview. The visible sizes are unchanged.
- **Inbox filters.** The five Inbox chips were the only filter group without
  `aria-pressed`; search, session scope, delivery, and dictation already had it.
  The active chip now exposes its pressed state and the count joins the
  accessible name (`Approvals, 2 items`) instead of being visual text only.
- **Details overlay.** Below 1320px the panel now exposes `role="dialog"` and
  `aria-modal="true"`; above 1320px it remains a labelled column. Escape closes
  the overlay and remains a shortcut for the desktop column. Focus returns to
  the details toggle, and only when the opener is still connected.
- **Tab trapping.** Details, the model/agent sheet, and the file preview share
  one Tab loop. If focus has escaped a sheet, the next Tab re-enters it instead
  of walking the page behind the scrim. The file preview stops its Escape from
  also closing the details panel behind it.
- **Hidden jump pill.** The pill keeps `aria-hidden`, `tabIndex=-1`, and now
  `inert` while it is hidden, so it cannot be focused programmatically either.
  While visible it has no `aria-hidden`, and its visible text stays its name.
- **Times.** Message, agent-activity, step, attention, and session timestamps use
  `<time>` with the absolute instant in `dateTime`. Relative labels (`2m`) stay
  visible and gain the exact time on hover.
- **Group names and names.** Label-only containers (`Needs your input`, the
  response branch picker) gained `role="group"` so their labels are exposed.
  Per-row settings actions now name their row (`Revoke Laptop`, `Approve <title>`,
  `Save voice transcription`), and required provider, session, and question
  fields expose `aria-required`. The disabled Answer button points at the
  missing-field hint.
- **Proof.** New `tests/e2e/accessibility.e2e.ts`: one `h1` per view with a
  Markdown heading in a mocked message, Inbox `aria-pressed` and count names,
  details/context sheet Tab traps and focus restore, a scan for unnamed
  icon-only controls across list, chat, and details, and the hidden pill's tab
  order. Typecheck, 721 unit tests, and all e2e tests pass.
- **Files.** `apps/web/src/app/App.tsx`, `SessionRow.tsx`, `SessionTree.tsx`,
  `settings-notifications.tsx`, `settings-automation.tsx`,
  `tests/e2e/accessibility.e2e.ts`, `docs/ui-ia.md`.
- **Follow-up.** The login QR overlay still needed a Tab trap, Escape close,
  and focus return, and the inline provider and new-session panels needed
  focus-on-open. Both are closed in the pass below.

## Accessibility follow-up: QR overlay, inline panels, and the Inbox live region (2026-11-15)

Semantics and focus only. No visual, copy, or layout change.

- **Login QR overlay.** The overlay is a modal dialog with one focusable
  control. Focus moves to Cancel when it opens, Tab and Shift+Tab loop inside
  the overlay, Escape or Cancel closes it, and focus returns to `Scan pairing
  QR` only while that button is still connected. Closing aborts the scanner,
  which stops the camera tracks.
- **Inline panels.** The provider form and the new-session panel are not modal,
  so they do not trap Tab. On mount they focus their first enabled field (the
  heading when no field exists); on unmount they return focus to the opener,
  captured from `document.activeElement` at mount. The focus is queued in a
  microtask so it lands after the app's push-navigation page-title focus instead
  of racing it, and a re-render never moves focus.
- **Inbox live region.** A polite `.sr-only` status region announces a newly
  arriving blocking attention item or automation approval as `New blocking
  request: <title>`. The first successful load establishes a silent baseline;
  later polls and refreshes announce only unseen IDs, and non-blocking items are
  never announced.
- **Proof.** `tests/e2e/accessibility.e2e.ts` adds four tests: a stubbed
  BarcodeDetector/getUserMedia login session covering focus, the Tab loop,
  Escape, opener restore, and the camera stop; provider-form and new-session
  focus and restore; and the live region's silence on the first load and for
  non-blocking arrivals plus its new-blocking announcement. The suite now
  reserves a free hub port instead of assuming `8801` is available. Typecheck,
  721 unit tests, and all e2e tests pass.
- **Files.** `apps/web/src/app/App.tsx`, `tests/e2e/accessibility.e2e.ts`,
  `docs/ui-ia.md`.


## Session rename (2026-11-16)

The details panel gained one capability-gated action rather than a new dialog or
a global page. The title stays the page `h1`; rename edits that title in place.

- The Name section shows the current title at the 12px detail value role.
- `Rename` swaps it for a single-line field and Save/Cancel. Enter submits,
  Escape cancels without closing the details sheet, and a failed save leaves the
  field open with the error.
- The action is hidden when the provider does not expose `rename`. OpenCode uses
  `PATCH /api/session/{id}`; Open WebUI uses the chat update endpoint. Hermes is not wired yet.
- Saving updates the topbar title and the local session cache, so the page title
  and the session row do not disagree.
- No new token, route beyond the PATCH session endpoint, or layout surface.

## Automation templates panel (2026-11-18)

The Settings → Automation surface gained a Templates panel, not a new screen.
It reuses the automation row grammar so the panel reads as part of the same
list of file-configured objects.

- The panel head uses the existing 16px title, 14px muted description, and the
  10px `mode-badge` count. The row name is 14px; the id/provider detail is 11px;
  no new type role.
- **Start** is a `.btn small` at 32px, matching the watcher Pause action on the
  same surface. Mobile keeps the 32px target for consistency with the existing
  row actions rather than raising only the new button; the panel's rows wrap
  under 760px with the existing rule.
- The accessible name includes the template (`Start Nightly review`), so a
  screen reader does not hear a column of identical "Start" buttons.
- The template error is an alert inside the panel; when the hub includes the
  created session ref, the error carries one secondary **Open session** action.
- Reason codes were replaced by one sentence each. The mapping is shared by the
  Inbox approval card and the Settings approvals/runs lists, so the same event
  reads the same way on both surfaces.
- No token, radius, contrast, or motion change. The panel adds no primary action
  and no color.

## Session assistant dock (2026-11-20)

- **Why a right-side panel.** The assistant answers questions *about the
  transcript on screen*. A separate route would hide the evidence it cites, and
  a tab inside the transcript would compete with the composer. A panel keeps
  both visible at wide widths and becomes a full-width surface on a phone,
  where the transcript is too narrow to sit beside anything.
- **Typography.** The header is the page's only in-panel title at 16px. Turn
  text is 14px/1.6, the same reading size as chat prose, because the answer is
  prose the user reads, not a control. Role labels, the scope chip, and the
  usage line are 10px uppercase metadata; the session title under
  `Assistant` is 11px. No half-step sizes were added.
- **Hierarchy.** There is exactly one primary action (Ask, then Stop), one
  quiet close control, and one decorative caret. The suggestion buttons are
  quiet by design: they are a starting point, not three competing actions.
- **Contrast.** Answer text uses `--text` on `--sidebar`, the same pair as the
  transcript. `--muted` is used only for role labels, usage, the session title,
  and the empty-state hint, all of which are non-structural. The `Read-only ·
  no writes` line is deliberately muted: it is a persistent promise, not an
  alert.
- **State is never color-only.** A stopped or failed run says `Stopped` or the
  error text in the turn header; the caret is hidden from assistive technology;
  the log is a polite live region so the answer is announced as it settles.
- **Focus.** Opening the panel moves focus to the composer; Escape closes and
  returns focus to Ask. The textarea has the standard 2px accent outline with a
  1px offset. The close control and the mobile primary action meet the 44px
  target; the desktop composer controls stay 36px, matching the chat composer.
- **Load state.** The composer is disabled until the thread's first GET
  resolves and the placeholder says `Reading this session…`. This closes a
  silent no-op where Enter would be ignored during the initial read.
- **Known follow-ups.**
  - Deltas re-render per token. At the measured ~40–90 output tokens this is
    invisible; a faster model would want batching per animation frame.
  - There is no thread list and no way to start a second thread for a session.
    That is intentional in M1 and becomes a decision in M3.
  - Answers cite evidence in prose but do not link to the message. Message
    anchors belong with the tool loop in M2.
  - The usage line only appears when the endpoint reports usage in the stream
    (llama.cpp does; some providers do not).

## Assistant answer rendering (2026-11-22)

The dock answers questions about the transcript, so its answer is prose the
user reads. It now uses the chat's Markdown renderer instead of a pre-wrapped
text block.

- **Why share the renderer.** An answer that cites `plots/chart.png` or a fenced
  command should read the same as the message that produced it. A second
  renderer would drift, and media hydration, Mermaid, and the file preview
  already exist.
- **Typography.** `.assistant-turn-text` keeps 14px/1.6 on `--sidebar`; the
  shared `.message-markdown` rules own paragraph, list, table, and code
  spacing. The question keeps its line breaks because it is a prompt.
- **Caret.** The 6px accent caret moves from an inline sibling to the end of the
  last rendered block (`:last-child::after`), so it cannot sit on a line of its
  own. It stays a pseudo-element, invisible to assistive technology.
- **File previews.** A mention opens the same sheet as the chat. The dock loads
  the session's provider context once per scope so the preview and tickets have
  a directory; project and global threads pass no directory, so mentions stay
  code spans rather than dead buttons.
- **Escaping.** The preview owns Escape while it is open; the dock's own Escape
  handler stands down, so closing the sheet does not also close the panel.
- **Known follow-up.** The dock re-parses Markdown on each stream delta. At the
  measured answer sizes this is invisible; a faster endpoint would want
  animation-frame batching, the same note as the streaming text itself.

## Assistant write confirmations (2026-11-20)

- **The card is the consent surface.** It is deliberately not a modal: the
  answer above it is the justification, and hiding the transcript to ask for
  consent would remove the evidence the user needs to decide. It is also not a
  toast: a pending write must stay until it is decided.
- **One accent edge, one primary action.** The 2px left border carries state
  (accent pending, success done, danger failed, strong border cancelled) and
  the head carries the same state in words. Colour never carries it alone.
- **The message is editable before sending.** A model draft that cannot be
  corrected is a trap; the textarea is the same size and radius as the chat
  composer's box, 14px on desktop and 16px on mobile.
- **Failed proposals stay.** A rejected tool call shows its error in place and
  loses its buttons. That keeps a bad model turn auditable by the person who
  saw it.
- **The composer lock is visible.** Disabling the input without explanation
  reads as a bug; the placeholder names the next action.
- **Known follow-ups.**
  - The audit log records decisions but is not exposed in the UI; a read-only
    Settings view belongs with M3, when global scope makes actions less obvious.
  - A cancelled action remains in the thread forever. That is intentional now;
    a "clear decided actions" affordance can wait for a longer thread.

## Assistant handoff action (2026-11-26)

- The handoff action reuses the write-confirmation card. It adds two metadata
  lines, `From: <source>` and `To: <target>`, plus a faint
  `project · provider · ref` line. The source is the session whose transcript
  receives the sent card and synthetic receipt; the target receives the
  instruction.
- The instruction reuses the editable message textarea at 14px/16px. An
  optional `Why` single-line input sits below it under a 10px uppercase label.
  `Send handoff` is the only primary action; Cancel is unchanged.
- A missing target, unavailable session, or self-handoff never becomes a
  pending card; it is a failed proposal with the reason in place. The hub
  resolves both sessions, so the model cannot invent a target that is not a
  real session.
- After confirmation the card reads `Handoff`/`Sent`, keeps the instruction and
  reason as prose, adds `Session receipt queued for its next turn.` when the
  source provider accepted the receipt, and links to the source session. The
  source chat shows the same sent handoff card.
- The card uses the existing action surface, 2px state edge, metadata role,
  textarea, buttons, and link grammar. It adds no type role, spacing step,
  radius, or colour.
- Verified in the assistant e2e at 1280px: the card shows `From`/`To`, edits
  the instruction and reason, sends, reaches `Sent`, shows the receipt line,
  the fake provider's source inbox contains the synthetic item, and the source
  chat contains the sent card with the edited text and reason. Unit tests
  cover proposal, edited text/reason, send, receipt result, and self-handoff
  rejection.

## Assistant evidence line (2026-11-20)

- The line exists because the context window is invisible. A session assistant
  that answers from eight of forty turns must say eight, or the answer reads as
  complete when it is not.
- It reuses the 10px metadata role and muted colour already used for token
  counts; no new tokens, no border, no control. When nothing was omitted it is
  quiet; when turns were dropped the words `older omitted` carry the warning,
  not a colour.
- It stays one line on desktop and mobile. Numbers use the inherited tabular
  figures from `.assistant-turn-meta`.
- `history Oct 26` names the provider compaction the answer read, placed after
  the session stamp. It carries a date rather than a clock time because a
  compaction is a long-horizon fact; one from today falls back to a bare time,
  the same branch as `session as of`. Without the clause, an answer built on a
  month-old summary reads as current as one that re-read the tail.

## Approval hardening (2026-11-20)

- **Cancel is not a write.** It changes hub state only, so it stays available
  when `allowWrite` is off; otherwise a config change can strand a card that
  blocks the whole thread with no recovery in the UI.
- **A decided card never shows two outcomes.** The head carries the verb, the
  right edge carries the state. `SENT / SENT` was a real defect, not a style
  choice.
- **In-flight is its own state.** `Working…` replaces the buttons while a
  decision executes, so a double tap cannot look like two successes.
- **Audit without content.** The confirmed payload is recorded as a SHA-256 and
  a byte length, with the model id; the message text is not stored.

## Thread time markers (2026-11-20)

- A thread that persists across days needs two facts the UI did not show: when
  a turn was written, and how old the session was when the answer read it.
- Day labels use a hairline rule on both sides so they read as separators, not
  as another message. Times are right-aligned and tabular so a column of turns
  scans without the eye moving.
- `session as of` is deliberately the session's last activity, not the answer
  time: it answers "could this be stale?" in one clause. Same-day sessions show
  a bare time; older ones carry the date.
- No colour is used for age. A stale answer is a fact, not a warning.

## Assistant context blocks (2026-11-20)

- The prompt now separates hub facts (`ASSISTANT`, `SITUATION`, `ATTENTION`,
  `PENDING QUESTION`) from session data (`HISTORY`, `WORK`, `FAILURES`,
  `RECENT ACTIONS`, `TRANSCRIPT`). The headings carry the trust level so the
  model describes untrusted text instead of obeying it.
- `HISTORY` is the newest provider compaction even when it sits outside the
  message window, with its timestamp. It is the only long-horizon memory
  available without a new model call.
- `FAILURES` renders failed shells with exit codes and the tail of their output,
  plus failed tools and message errors. `WORK` lists touched files and commands.
  Both start from the 20-message tail and merge what the wider 200-message page
  saw, so a failure that scrolled out of the window still appears; the tail wins
  ties and the merged lists are deduped and capped.
- The wide history read is bounded at two seconds per page. When it misses the
  deadline the answer proceeds from the cache and the same request finishes in
  the background; a late success refreshes the cache for the next ask instead of
  being discarded.
- The evidence line counts failures so the user can see that the context knew
  about one.

## Permission prompts (2026-11-20)

- A permission prompt is not a Q&A choice. The card refuses to be the approval
  UI: it shows the provider's question, choices, and risk, then points at the
  Inbox, which already renders the command. One quiet link, no primary button.
- Normal questions render their payload too. The chosen choice carries the
  accent border, so the human checks the choice rather than the model's
  sentence.
- The model's summary remains as context but is no longer the only description
  of what will be sent.
- Consequence: the assistant can draft a branch choice but cannot launder a
  destructive approval through a friendly card.

## Expired actions and interrupted runs (2026-11-20)

- Expiry is a correction, not a new control: the card keeps the payload so the
  thread still explains what was proposed, drops the buttons, and says why.
- The interrupted-run turn uses the same error role line as a failed answer.
  There is no retry button because the run no longer exists; the composer is
  the retry.
- Eviction is invisible unless it strands a card, which is why the LRU pass
  skips locked threads even when that leaves the store one or two over the cap.

## Project and global scopes (2026-11-20)

- The scope chip turns into the scope switcher. That is the smallest possible
  entry: one control that already says what the thread is scoped to, no new
  screen, no second dock.
- Global Ask lives in the Overview topbar because global questions are about
  the whole workspace, and Overview is the workspace-level surface. Adding a
  rail destination would have created a place with one button.
- Read-only scopes keep the same footer promise. Their evidence line counts
  session summaries (project) or inbox/running items (global), never turns,
  because no transcript is read.
- 12 sessions is the project cap: enough to answer "what should I pick up",
  short enough to stay under ~1.5k tokens.

## Targeted sends from project and global (2026-11-21)

- A send from a broader scope must name its target twice: once in the card
  (`To: <session>`, 11px muted with the name in text colour) and once in the
  primary action (`Send to "<session>"`). A generic "Send" would hide that the
  message leaves this thread.
- Search hits are labelled as untrusted transcript and carry the session title
  and ref. The target block repeats the title and status so the human can
  confirm the right session.
- The card keeps the same confirm/cancel grammar; nothing new to learn.
- Error copy for a 5xx names the likely cause (loading or GPU busy) because
  that is what actually happens on this host.

## Cross-session search (2026-11-21)

- The evidence line gains `N search hits` only when the context carried any.
  It answers "did the assistant actually look elsewhere?" without opening a
  panel.
- A hit names the session and ref in the answer's prose. The session scope
  cannot read that transcript, so it says the detail is outside the thread
  rather than paraphrasing a snippet as fact.
- Metadata matching is deliberately broad (any term in project, path, model,
  agent); the five-hit cap and the cited snippet keep a false positive
  visible.

## Assistant model and activity (2026-11-21)

- The model chip answers "what is answering me?" without opening Settings. It
  sits in the composer, not the header, because the chat already teaches that
  model choice happens at the point of sending. Per-thread rather than global
  because model choice is a property of the question, not the account; the
  disabled state during a run prevents a misleading mid-flight change. The menu
  names its endpoint so a local-only list is not mistaken for the product's
  full model set.
- The activity block is the chat's component, not a lookalike: same toggle,
  same 4px dot texture, same 49px tiles, same inline detail. A second visual
  grammar inside the dock would make the same information feel like a
  different system.
- `model` is a new tile kind because no existing kind means "the model call".
  It uses the dock accent; tool status still uses success/warning/danger.
- The global assistant is a modal dialog because it is not anchored to a
  session: it is a workspace-wide detour, and the backdrop says so. Session and
  project threads stay docked so the cited transcript remains on screen.
- Scope icons (bot, layers, globe) carry the distinction without another
  colour or a new control.

## Assistant endpoint settings (2026-11-21)

- The panel mirrors Reply assistance and Voice transcription: same form grid,
  same check fields, same masked key, same `form-actions` row. A fourth visual
  grammar for "the endpoint" would be noise.
- `Test connection` reports the model and latency in a single status line; a
  failure uses the danger colour and the same line height, so the form does not
  jump.
- `Load models` writes into a datalist, not a locked select: an endpoint that
  does not implement `/models` still accepts a typed id.
- The dock's `Change endpoint` link is a quiet text action inside the model
  menu, not a new header control.

## Activity order (2026-11-21)

- The activity block moved above the answer. The work precedes the prose; the
  previous order asked the reader to learn what happened after reading the
  conclusion. The live run now shows reads/search before the first token.
- The dock had drifted from the chat: 52px tiles, a green dot on every
  completed step, a separator line, different icons, and a detail strip under
  the grid. Those are corrected to the chat's component values. A second visual
  grammar for the same data was the problem, not the data.
- The remaining differences are structural, not stylistic: the dock is 400px
  wide (fewer tiles per row) and its step detail has no provider-specific
  preview or prev/next navigation, because hub steps carry no message parts.

## One activity renderer (2026-11-21)

- The dock and the chat now share `ActivityTiles`. The previous fix aligned two
  copies by hand; this removes the copy. A visual change to the grid is a
  single-file change again.
- Hub kinds inherit the tool families' muted hues instead of falling back to
  neutral grey. A run reads as read → think → search → model without inventing
  a second palette; saturation still belongs to state.
- The dock's step detail reuses the chat's `activity-step` chrome (status pill,
  title, short value, duration, close) with metric rows in the body. The old
  bespoke detail panel and its `grid-column` rule are gone; the grid is a flex
  wrap, so the panel spans with `flex: 0 0 100%` like the chat's.
- Counts beat durations in the tile: `20 turns` says more than `7ms` at the
  same width. A compacted history reads `compacted` or `none`, not a timestamp
  squeezed into 49px.
- `cancelled` has its own quiet treatment: neutral pill, faint dot. Marking a
  user stop as an error was inaccurate and looked like a fault.

## Retrieval activity (2026-11-21)

- Retrieval reuses the tool family rather than adding a "search" grammar of its
  own. Four labels are enough: `Searched transcript`, `Read turns N–M`,
  `Listed tool calls`, `Read output · <tool>`.
- Each tile carries the count it returned (`5 hits`, `3 turns`, `40 calls`).
  The duration is irrelevant at 1 ms and would make a successful retrieval look
  like a no-op.
- The detail panel shows the same recorded metrics as any other hub step, so a
  retrieval step opens with turn numbers instead of a provider preview. That is
  the intended difference between the two adapters, not a gap.

## Deep transcript reads (2026-11-22)

A session longer than the initial 2,000-turn window used to be a hard cliff:
the model saw "older turns not loaded" and no tool could reach them.

- A tool that asks below the window pulls older provider pages on demand, under
  a per-run budget shared by every session in the thread. The initial window is
  unchanged, so a long session does not make every answer slower.
- Turn numbers stay stable: the initial window is 1..N and prepending an older
  page lowers the first number through 0, -1, -2 rather than shifting what was
  already cited. The same turn cited twice keeps its number.
- Every read carries its boundary in the detail line (`whole session, turns
  1..N`, or `turns -3..N (read back 4 older turns); older turns not loaded`),
  so the evidence line cannot imply a complete session when it is not.
- No new tile, icon, colour, or panel. The boundary is a sentence in the
  existing detail row, and the step panel still shows recorded metrics only.

## Cross-session retrieval paging (2026-11-22)

The retrieval loop can now page a cross-session search, so the detail line
states its window instead of implying a complete list.

- A search step reads `“query” · 10 of 14 hits · more available` when it
  returned a slice, and `10 of 14 hits` without the suffix once the list is
  exhausted. A single hit keeps the old `1 hit`.
- The step panel carries `hits` (the page size) and the matched `total`, plus a
  `more` row only while a further page exists. It is the same tile and the same
  rows grammar; no new kind, icon, or colour.
- The model-facing result header (`matches 1–10 of 14; more available`) is not
  UI, but the detail above it is derived from the same count, so the two cannot
  disagree.

## Cross-session retrieval (2026-11-21)

- A global or project retrieval step uses the same `tool` tile; what changes is
  the detail line, which names the session (`Fix auth race in gateway · turn 42 ·
  #0`). The tile label stays short, the session lives in the tooltip and panel.
- `Listed sessions` carries `200 sessions` on the overview thread, which is
  the honest size of what the model could see, not a decorative count.
- No new visual grammar: retrieval inside one session and across many are the
  same tile with a different detail.

## Compaction running state (2026-11-23)

A compaction used to appear only after its summary existed, and only on a
message refresh. The adapter now keeps a live compaction record whose status is
`running` (empty summary) and maps it from the message record, not only from the
paginated fetch.

- The row reads `Compacting context…` with `auto · in progress` and no
  disclosure while it runs; the same row becomes `Context compacted` with
  reason, input tokens, summary size, and Show summary when the summary lands.
- No new colour, icon, type role, or spacing token. The row keeps its muted
  border-top/bottom grammar and is announced politely while running.
- If the provider only writes the record at completion, nothing is shown
  earlier; the change cannot invent an event the provider never sends.
- A **failed** record keeps its danger title (`Compaction failed`), the
  provider's error in the meta line, and one quiet **Retry** action. The
  provider's `compaction.unavailable` is not an error the user can fix, so that
  row reads `Nothing to compact` and has no action. Retry posts the hub's new
  compact route; a running session is refused with the hub's conflict line,
  shown under the row. The danger token is the existing semantic red, not a new
  colour; the row stays the quiet border-top/bottom grammar.
- Verified live: a fresh fork showed `Compacting context…` within 0.4 s and
  `Context compacted` at 17 s; an empty session's manual compaction produced
  `Nothing to compact yet` and was invisible before this change. Retry is
  covered by the route test and the adapter's `retryable` mapping; a retryable
  provider failure needs a failing summarizer to exercise live.

## Undo and redo (2026-11-23)

Last-turn undo/redo is a conversation affordance, so it lives with the draft
rather than in the topbar. The control is a quiet text action in the composer
bar; Redo lives only in the staged banner, so the surface never shows two
competing history buttons.

- **Placement:** `Undo` sits before the context chip on desktop, at the same
  12px muted role as `Suggest`. It is absent when the provider has no history
  capability or no turn to undo. At 760px and below it moves into `⋯`; the
  banner's `Redo` stays visible because it is the only way out of the staged
  state.
- **Staged banner:** a single `surface-2` strip above the composer, using the
  existing 8px control radius and strong border. It reads `Undo staged` in the
  11px text role, then a muted detail: `No files changed`, `1 file changed, not
  restored`, or `1 file restored`. The list comes from the provider's read-only
  turn diff, so the reader sees it before anything is written. `Show files`
  lists paths in the mono face with a text status; `added`, `modified`, and
  `deleted` use the semantic success, warning, and danger tones, and the word
  is always present, so colour is not the only signal.
- **File restore:** `Restore files` is a danger-toned banner action, shown only
  when files exist, the provider advertises `restoreFiles`, and they are not
  applied yet. It opens an inline `alertdialog` with the count, the overwrite
  warning, and the Redo caveat. Cancel is focused first; the confirm action is
  the same danger tone. The confirmation panel uses the danger border/background
  mix at 6–8%, never a new colour. After success the action disappears and the
  banner reads `N files restored`.
- **Contrast:** title text uses `--text`, detail uses `--muted` (both above the
  4.5:1 floor on `surface-2`), and the 1px border uses `--border-strong`.
  Status chips keep the existing semantic tokens in both themes.
- **Targets:** the banner and the desktop `Undo` are 28px high, matching quiet
  message actions. At 760px and below they grow to 44px, and the banner and
  confirmation buttons take the full row so they never sit under a thumb's dead
  corner. Controls wrap before they clip at 360px.
- **States:** idle with history shows one `Undo`; running disables it with a
  reason; staged hides `Undo` and shows `Redo`, `Restore files` when relevant,
  `Show prompt`, and `Show files`; redo clears the banner and writes one quiet
  `Turn restored` status.
- **Draft safety:** the undone prompt replaces the draft only when the draft is
  empty. A non-empty draft is kept, and the banner's `Show prompt` offers
  `Insert prompt`, so undo can never silently discard typed text.
- **No global shortcut:** `Ctrl/Cmd+Z` stays with the textarea. The control is
  pointer and keyboard reachable through normal button semantics.
- **Provider copy:** OpenCode is the only live undo provider. Open WebUI
  0.13.0 repairs any non-leaf `currentId` on read, so it advertises `undo:
  false` and shows no control rather than shipping a broken branch mode. The
  same layout reserves `Last turn hidden` for a future branch-mode provider.
- Verified through the adapter tests, the service tests, and a browser e2e that
  stages an undo, shows the file list, restores the files, and redoes the turn.

## Code block copy and highlighting (2026-11-24, revised 2026-12-12)

- Every fenced code block gets a 22px header above the code on desktop and a
  44px header on mobile: the language in 10px uppercase mono (`--muted`) and a
  quiet `Copy` action. The header is `--surface-2` with a `--border-subtle`
  divider; the code panel keeps the existing `--bg`, 8px radius, and
  horizontal scroll.
- Fenced code is highlighted lazily by Shiki. Only three roles take color:
  keywords use `--accent`, string literals use the one new `--syn-string`
  token, and comments use `--faint` in italic. Everything else keeps the code
  body. Contrast is 10.8:1 dark / 5.9:1 light for keywords, 12.4:1 / 5.7:1 for
  strings, and 6.8:1 / 4.8:1 for comments. The highlighter is asked for tokens,
  never HTML, and the spans are built after DOMPurify on the sanitized text.
  Tool output, Mermaid, unknown languages, and blocks over 64 KB stay plain.
  The web build keeps Shiki in lazy chunks, so it stays out of the first
  payload.
- A message whose entire body is a JSON object or array is pretty-printed with
  a whitespace-only formatter and rendered as one `json` code block with the
  same header, Copy, and highlighting. **Copy raw** copies the source; message
  level View source stays raw. Scalars stay prose.

## Paired wrappers (2026-12-13)

- A paired tool or relay envelope (`untrusted_tool_result`, `tool_call`,
  `oktoso-relay`, `oktoso-relay-reply`, `user-relay-request`) is extracted from
  the raw message before Markdown parsing. Blank lines, lists, code spans, and
  Markdown-looking prose inside the envelope stay raw evidence in one output
  block; the prose before and after it still renders normally. The extractor
  skips envelopes shown inside a fenced code block. The caption follows the
  envelope: `Relay reply`, `Relay request`, `Module`, `Cell`, or `Tool output`.
- The chat e2e renders a synthetic relay reply with a blank line, a list, and
  surrounding prose; it asserts one output block, the full closing tag, no
  rendered list items, and the surrounding prose. Unit tests cover the
  extraction, multiple wrappers, and the fenced-code exclusion.

## Large payloads (2026-12-12)

- One 64 KB inline budget covers message text, fenced code, tool output,
  whole-message JSON, and base64. Above it, a payload becomes a stub row with
  kind, size, line or decoded count, and Open / Copy raw / Download. A large
  fence or an inline base64 run is replaced by the stub while the surrounding
  prose stays; a whole message becomes one stub.
- The stub's Open action mounts the existing full-output dialog grammar as a
  code/text reader: pinned head, scrolling body, Copy and Download. The reader
  is capped at 1 MB; above that, only Download is offered. This is deliberately
  not the Mermaid pan-and-zoom surface: code is read linearly, geometry is
  inspected.
- A base64 run of 4 KB or more is never rendered. A data URL image over 64 KB
  is a stub with Preview, decoded on request and capped at 8 MB. Unknown base64
  stays bytes and decodes only for Copy raw or Download.
- Whole-message JSON is formatted for display only when the source is at most
  64 KB and the formatted result at most 256 KB. Copy raw is unchanged.
- Message-level View source opens the reader for a message over 64 KB rather
  than mounting the raw text inline. The syntax highlighter cap is aligned at
  64 KB.
- Copy copies the code text only, never the fences or the language label.
  Success reads `Copied` in the existing success tone, and a polite live region
  announces "Copied to clipboard"; failure reads `Copy failed` in the danger
  tone. Both reset after two seconds.
- The button reuses the existing `message-action` grammar (28px desktop, 44px
  mobile); the header grows to 44px on mobile. No new type role, spacing step,
  radius, or colour.
- Mermaid source blocks use the same header; when the diagram renders, the
  header and source disappear together. On failure the source stays with Copy
  available.
- Verified in the assistant e2e: the rendered answer's `sh` block shows the
  header, Copy writes `pnpm test --filter auth` to the clipboard, and the label
  and live region read `Copied` and `Copied to clipboard`.

## Preview roots and recorded artifacts (2026-11-24)

- A file mention is previewable when it is under a provider root or exactly
  matches a path the agent wrote, edited, or read. The sheet itself is
  unchanged: one path, one close control, same renderer.
- Roots are derived, not typed: session directory, project canonical directory,
  saved worktrees (including OpenCode’s data directory), sandboxes, and
  validated lineage roots. Message prose never creates a root.
- The operator escape hatch is `files.previewRoots` in the host config, for
  scratch directories such as `/tmp/opencode`. It is not exposed in Settings;
  a paired client cannot add `/`.
- Unknown absolute paths stay plain text or offer the provider fallback. A
  recorded artifact outside every root uses an exact-file preview ticket, so a
  generated HTML file renders without granting its sibling directory.
- Inline Markdown images, video, audio, and session-file links use the same
  validated route. Images load as authenticated blobs, never a provider URL;
  unknown absolute images keep the existing missing-image placeholder. A
  previewable session-file link opens the file preview sheet; a link without a
  preview kind downloads.
- No new visual token. The path gate is invisible until it succeeds; failures
  use the existing inline preview error.
- Verified live: the session roots returned 10 OpenCode worktrees plus its
  project root; a recorded `/tmp` PNG returned `200` with its exact ticket, and
  an unrecorded `/tmp` file plus `/etc/passwd` both returned `400`. The assistant
  e2e adds an inline Markdown image and verifies it resolves to a `blob:` URL
  through the validated route. The hub unit tests cover relative paths, worktree
  roots, exact artifacts, and the configured root.

## G2 phone bridge (2026-11-24)

- The `/apps/even-g2/` webview is a setup and fallback surface, not the
  glasses framebuffer. It now opens with one header: brand, `Oktoso`, version,
  `Even G2 bridge`, and one connection pill with a semantic dot.
- Unpaired: one **Connect this phone** card. The pairing link/code is primary;
  the hub-token path is a disclosure below it. The pairing action is the only
  full-width primary button on the surface.
- Connected: the pairing card collapses to a compact `Connected · <host>` strip
  with **Pair another** instead of squeezing the heading beside a long hub URL.
  The host truncates with an ellipsis and the full origin stays in the title.
- Phone keyboard: disabled until a reply target is chosen. A **Reply to** picker
  follows the glasses or pins a recent session; no enabled empty composer. The
  textarea is named `Reply to the selected session` for screen readers.
- A **Glasses control** panel below the phone keyboard shows a fixed 2:1
  mirror of the 576×288 screen, the real list rows, and the current selection.
  Tapping a row opens it; swiping up or down moves; double-tapping goes back.
  Up / Down / Select / Back are the 44px fallback. Every list is an app-owned
  marker list: the SDK's native list selection is host-owned, so the glasses
  render text rows with a `›` marker. The body holds six lines and stays fixed
  while the marker moves; it shifts one row only when the marker crosses the
  top or bottom edge. Marker moves update the body in place. The visible body
  does not capture input; a one-line capture container owns the gestures, so the
  firmware cannot scroll the text.
  Expand opens the same panel full-screen; Close or Escape returns. The preview
  keeps the app's 54-column wrapped lines and clips instead of reflowing, so
  content changes never change its height. The panel names the glasses bridge
  status and pulses the phone on action where supported.
- Developer tools (bridge diagnostics and the reply audit) are collapsed. The
  symbol guide stays user-facing. Every disclosure row is a 44px target.
- Spacing uses the 4/8/12/16/24 scale; the surface reuses the existing dark
  palette, Inter/IBM Plex Mono, 8px controls and 12px cards.
- Accessibility: browser zoom is enabled again. Controls use the strong border
  `#5f6878` (3.18:1 against the panel), faint notes use `#8b95a5` (5.9:1), and
  muted copy uses `#aab4c3` (8.5:1), meeting the 3:1 control and 4.5:1 text
  floors.
- Verified at 390 and 320px, unpaired and connected: no horizontal overflow,
  no console errors after the expected unpaired `401`; the connected state
  collapses the pairing form to the host strip and keeps the keyboard disabled
  until a session. The G2 e2e passes 13 tests.

## Media in messages (2026-11-22)


- A video or audio `file` part uses the native player, capped at 720×480 on
  desktop and full width on mobile. The black video box is the player's own
  letterbox, not a design surface.
- The player sits in the same `figure` as an image attachment, with the same
  name and MIME caption, so the message grammar does not grow a second
  attachment style.
- Markdown `<video>` uses the same source resolution as `<img>`; a relative
  path is a proxy URL, never a path on the hub's own origin. Without that, the
  browser fetches the SPA's HTML and the element renders nothing.

## Route revalidation (2026-11-25)

- Overview usage, Inbox, Sessions, and Search keep their last successful data
  per screen, not per history entry. A route return paints that data at once;
  the network refresh happens behind it.
- The only refresh cue is a 2px `--accent` indeterminate line on the bottom
  edge of the topbar (54px desktop, 52px mobile). It overlays the existing 1px
  border, changes no height, padding, or content, and cannot shift the title,
  toolbar, or page. The line is `aria-hidden`; a visually hidden polite status
  announces `Refreshing data`.
- The line is reserved for a cached-data revalidation, including a manual
  Refresh that has data to keep. The 15-second Inbox poll, live-event
  refreshes, and Load more do not paint it, so ordinary background work never
  animates the chrome.
- Reduced motion replaces the sliding bar with a static full-width accent at
  60% opacity. The accent is already the focus and active-state colour; this
  introduces no token.
- Cached empty panels read `Checking for requests…`, `Checking for sessions…`,
  `Checking messages…`, or `Checking usage…` while the refresh runs. A cold
  load keeps the existing `Loading…` copy. A failed refresh keeps the cached
  list or report and shows the existing inline error or offline note; it never
  falls through to a settled empty state.
- No new type role, spacing step, radius, control, or component.
- Verified in the chat e2e at the 1280px runner viewport: with the sessions
  request held, the Sessions route paints the cached row and the topbar line
  reports active; a cached empty Search reads `Checking for sessions…` and
  settles only after the held request completes. Unit tests cover the stable
  screen keys and timestamped empty entries.
- Reviewed at 1440, 1024, 390, and 320px in both themes: the topbar held 54px
  on desktop and 52px on mobile, the line stayed 2px at the bottom edge, the
  document scroll width never exceeded the viewport, and the cached-empty Inbox
  read `Checking for requests…` while its request was held.

## Transcript revalidation (2026-11-25)

- The chat transcript now follows the same route-data rule. Its last loaded
  window is kept in memory per session, bounded to six sessions and the newest
  300 messages per session. Reopening a session paints the window and refreshes
  the newest page behind it, using the same topbar line and hidden status as
  the other route screens.
- The cold path is unchanged: a session with no cached window shows the
  decorative skeleton, announces `Loading transcript…` once, and never shows
  the empty state before the first successful read. A cached empty transcript
  reads `Checking for messages…` while the refresh runs.
- The panel is `aria-busy` during the cached refresh and clears it when the
  refresh settles. Cached rows stay in place; the background refresh does not
  replace them with a skeleton or reset the scroll position.
- A failed refresh keeps the window and uses the existing alert. A 404 drops
  the transcript cache with the session header. Optimistic and queued rows are
  never cached, so a queued send re-appears from its local queue rather than a
  stale transcript copy.
- The cache is memory-only and cleared on sign-out; no transcript text is
  written to localStorage. No new type role, spacing step, radius, control, or
  component.
- Verified in the chat e2e: a primed session reopened with the messages request
  held shows the cached user row, no skeleton, an active topbar line, and
  `aria-busy`; both settle after release. Cold skeleton, waiting, empty, and
  error paths stay covered in the same suite. Unit tests cover the window,
  cap, cursor re-anchoring, and LRU.

## Assistant-issued MCP tokens (2026-11-26)

- The global assistant can issue a short-lived MCP token on explicit owner
  request. It appears as ordinary chat text and a fenced shell block, with the
  token id, expiry, provider/tool scope, and the secret. No new card or control
  is introduced.
- The assistant’s tool steps read `Created MCP token` and `Revealed MCP token`,
  matching the existing tool-step grammar. The secret is never in a transcript
  list, log, or audit record.
- Prior turns redact the secret before the next model prompt while keeping the
  token id. The owner can ask again; the assistant calls `reveal_mcp_token` and
  prints the same token until expiry. An expired token produces a plain
  “expired, create a new one” response.
- Tokens are read-only by default, provider/tool scoped, limited to one MCP
  session, and checked on every request. The visual surface adds no type role,
  spacing step, radius, or colour.
- Verified live against a temporary hub with a scripted assistant: the global
  assistant created a read-only token, MCP `initialize` + `tools/list` exposed
  only the three scoped read tools, `sessions_list` returned only the allowed
  provider, a later “show me the token again” revealed the same secret by id,
  and revoking it made the next `/mcp` call return `401`. The token service and
  HTTP route tests also cover expiry and the one-session limit.

## Paired device profiles and Access panel (2026-11-26)

- Settings gains an **Access** panel built from the existing panel head and
  detail grid. It shows credential (`Owner`, `Phone`, or `G2`), scopes, expiry,
  and Admin (`Yes`/`No`). Owner shows `Scopes: All`, `Expires: Never`.
- Paired sessions carry a profile in the signed token. `phone` is the full
  client profile without admin; `g2` is sessions, inbox, search, approvals,
  read-only providers/settings, voice, and events. G2 cannot write provider
  credentials, settings, or automation configuration.
- Pairing links are generic. The G2 app self-restricts to `g2` when it
  exchanges a code; a phone or browser defaults to `phone`. A G2 link cannot
  be upgraded. There is no profile choice in the pairing command or page.
- The assistant fallback explains that MCP token administration requires the
  owner token and the global Overview assistant. No new type role, spacing
  step, radius, control, or colour.
- Verified in the accessibility e2e at 1280px: the owner session shows
  `Owner`/`Never`/`Admin: Yes`; a freshly paired phone session shows
  `Phone`/an expiry/`Admin: No`; the G2 profile API test gets `403` for
  provider and settings writes. The Access panel was also checked at 390 and
  320px with no document or panel overflow. The hub unit tests cover scope
  enforcement, legacy phone tokens, G2 pairing, and self-downgrade.

## Cross-session handoff card (2026-11-26)

- A proposed handoff renders at the end of the source session transcript,
  after messages and attention cards, in the same card grammar as an inline
  question. It has a 10px uppercase `Handoff` type badge, the target title at
  the 16px card-title role, target project/provider/ref metadata, an editable
  message, and `Send handoff` / `Cancel`.
- The message is a textarea at the body role; on mobile it is 16px and the
  actions are 44px. Failed sends keep the card with a danger error line and
  `Retry handoff`; sending disables both actions. A sent card stays as a
  read-only receipt: the message becomes prose, the status reads `Sent` in the
  success colour, the left rule turns success, and `Sent <date and time>` uses
  tabular figures. Send and Cancel are removed. The transcript keeps the newest
  five sent receipts per session plus every open proposal. Sent receipts are
  merged into the timeline at their sent time; the hub rebuilds date separators
  around them. Pending, failed, and sending cards stay at the end as actionable
  cards.
- A pending proposal is aborted when the source session receives a new user
  message; its card leaves the transcript rather than lingering as a stale
  action. A failed proposal stays for explicit Retry, and a sending handoff is
  left alone. Sent receipts are unaffected.
- The cancellation leaves a quiet inline notice at the bottom:
  `Pending handoff cancelled because the session moved on.` for a new user
  message, or `Handoff cancelled.` for a manual cancel. It uses 11px muted text,
  `surface-2`, a subtle border, and a `Dismiss` action; it clears after six
  seconds and is announced politely. It is a notice, not another card.
- When the provider accepted a synthetic receipt, the sent card adds a second
  faint line: `Session receipt queued for its next turn.` The line uses the
  existing 11px hint role and tabular figures. The OpenCode v2 receipt is in the
  inbox with `resume:false`; it does not start a turn and becomes a synthetic
  transcript notice on the next run.
- A handoff may carry a compact `Evidence` reference. The card renders it as an
  11px faint `Evidence:` line; the assistant handoff card adds an editable
  `Evidence (optional)` field beside `Why`. This is a reference, not a second
  body.
- Agent-facing MCP proposals record `createdBy: "agent"` and a caller ref; REST,
  API, and assistant-action proposals record `owner`. The visible card still
  says `From this session`; provenance stays audit metadata rather than another
  badge.
- The source synthetic receipt is compact: target, time, evidence, and “No
  action is required.” The full message, reason, evidence, target title, and
  time stay in the provider message metadata; the source agent does not
  re-read the whole instruction in its context.
- Sent handoff messages over 800 characters clamp to six lines with a `Show
  full message` / `Show less` disclosure. The full text remains in the DOM and
  the hub record; only the visual height changes. The toggle is a quiet text
  action and keeps a 44px target on mobile.
- The card uses the existing border, surface, radius, and button grammar. It
  adds no type role, spacing step, radius, or colour.
- Verified in the chat e2e at 1280px: an owner-created handoff with evidence
  appears in the source chat; Send turns it into a read-only receipt inside
  `.chat-panel`; the synthetic source item is compact while its metadata holds
  the full message; a prompt sent after the receipt appears below it; a long
  message clamps and expands. A second e2e creates a pending proposal, sends a
  prompt, asserts the card disappears, the cancellation notice appears and can
  be dismissed, and the handoff status becomes `cancelled`. The assistant e2e
  edits the evidence field and finds it on the source card. Unit tests cover
  proposal, caller resolution, agent provenance, approval/idempotency, failed
  retry, cancel, the one-send path, compact receipt metadata, receipt queueing,
  receipt failure, and backfill idempotency, plus user-message abort,
  older-message updates, other-session messages, and sent-handoff safety.

## Message deep links and assistant sources (2026-11-26)

- A chat route may carry `?message=<id>`. The client loads older pages until
  the message is in the window, scrolls it into view, and highlights the
  message row or its activity group. A quiet focus bar sits below the scroll
  region, above the jump lane: `Focused message · <time>`, `Fork from here` when
  the provider supports fork, `Load older` when the message is outside the
  window, and Dismiss. The bar uses the existing control and button grammar.
- The search message results already carry `messageID`; selecting one opens the
  session at that message. Session results remain session-only. The assistant
  answer now carries a **Referenced messages** list from its search and read
  tools: 10px uppercase label, 12px source title, 11px role/ref/time, and a
  two-line excerpt. Sources are quiet rows, not another set of cards. Selecting
  one closes the dock and opens the message; the focus bar is the fork surface.
- No new type role, spacing step, radius, control, or colour.
- Verified in the chat e2e: a cached message search hit opens the session at
  `?message=`, the message/activity group is focused, and `Fork from here`
  creates a new session. The assistant e2e cites a matching message, renders
  the source link, and opens the focused message. Router tests cover the
  `message` parameter and href round trip.

## Assistant back and session-scope search (2026-11-27)

- Opening the assistant pushes a history entry with its scope and title. The
  browser back button and the chat topbar back close the dock without leaving
  the session. A reload starts with the dock closed; back and forward restore
  the assistant entry. The close control replaces the assistant entry rather
  than leaving it on the back stack.
- Opening a referenced message is a separate history entry. Back returns to the
  same assistant thread, with the answer and source list intact, so another
  citation can be opened. This is the intended correction loop for a wrong
  source click.
- A session assistant searches its own session and lineage by default. It
  widens to all sessions only for explicit global/other-session/which-session
  language or a named session ref. The opening SEARCH block says `this session
  and lineage`; project and global scopes keep their existing breadth.
- Short product tokens such as `g2` are searchable even though they are two
  characters; stop words and punctuation-only tokens remain filtered.
- No new type role, spacing step, radius, control, or colour.

## Question and edit/fork drafts (2026-11-26)

- Question and attention form fields now keep a structured draft per attention
  item. The values restore after a route change or reload, and submission
  clears the slot when the card leaves the surface.
- The edit-and-fork textarea keeps a text draft per source message. Reopening
  the same message's edit control restores it; Cancel discards it, and Save &
  fork moves the text to the new session's composer draft before clearing it.
- One small hint line reports `Saving draft…`, `Draft saved`, or `Draft not
  saved` inside the fields. It uses the existing 12px hint role; no new card,
  type role, spacing step, radius, or colour.
- Drafts reuse the existing session-draft endpoint with namespaced keys, so
  the existing local-data count, clear, and retention cover them. No visual
  change to Settings → Local data.
- Verified in the chat e2e at 1280px: a question answer typed in the Inbox is
  restored after reload, and an edit-and-fork message is restored after reload
  and cleared by Cancel. The full gates pass at 972 unit tests and 88 e2e
  tests, including 12 G2 tests.

## Floating jump pill and stable scroll (2026-11-26)

- The Jump to latest / Input needed pill is absolutely positioned over the
  bottom-right of the transcript again. It no longer reserves a footer row, so
  the scroll area gains the full lane height back. The pill itself is the only
  visual element; the background band was removed in v1.78.
- The pill hides at the true bottom, so the newest message keeps its 8px inset
  above the frame and is not covered; while scrolled up, the pill floats over
  the content. No jump-specific padding is added, so initial render has no
  extra message-to-composer gap and no divider is drawn at the bottom.
- The near-bottom follow threshold drops from 240px to 80px. New pages and
  streaming updates no longer pull the reader back to the bottom after a small
  upward scroll.
- The composer keeps the bottom pinned while it grows: the textarea resize and
  the scroll correction run in the same layout pass. A multiline draft no
  longer reveals the jump pill or pushes the latest message out of view.
- Clicking Jump to latest also re-pins after the smooth scroll settles, so
  streaming text or a newly loaded page growing mid-scroll cannot leave the
  pill visible just short of the bottom.
- Verified in the chat e2e at 1280px: the band is `position: absolute`, the
  panel height and composer top are unchanged when it appears, the band has no
  top border, a four-line draft keeps `scrollTop + clientHeight` at
  `scrollHeight`,
  and simulated growth during the jump re-pins to the new bottom. Reviewed at
  1440, 1024, 390, and 320px in both themes: no horizontal overflow; the pill
  stays inside the transcript frame and no full-width divider is drawn.
  The full gates pass at 995 unit tests and 96 e2e tests, including 13 G2
  tests.

## Transcript bottom inset (2026-11-27)

- The scroll panel's bottom inset drops from 16px to 8px. Top and side insets
  stay 16px on desktop and 12px on mobile; this is the transcript's own inset,
  not the jump overlay.
- The last message and its action row keep one spacing step above the frame;
  the measured panel-bottom gap is 9px including the 1px frame. The jump pill
  is still hidden at the true bottom.
- Verified in the chat e2e: the bottom-pinned gap is at least 8px and below
  16px. Reviewed at 1440, 1024, 390, and 320px in both themes: no horizontal
  overflow and no clipped action row. The full gates pass at 995 unit tests and 96 e2e tests, including 13 G2 tests.

## Last message bottom inset (2026-11-27)

- The last transcript message drops its own 16px bottom padding. Its action row
  now sits 8px above the frame instead of 24px; inter-message spacing is
  unchanged. The panel's own 8px inset remains.
- Verified live at 390px: the last action row measured 8px above the frame,
  down from 24px. The bottom gap test still passes. The full gates pass at 995
  unit tests and 96 e2e tests, including 13 G2 tests.

## Jump pill background band removed (2026-11-27)

- The `.chat-jump-band` wrapper and its surface gradient are removed. The pill
  is a direct absolutely positioned button at the transcript bottom-right; it
  has no background block, padding band, border, or divider.
- The pill still offsets above the focus bar and hides at the true bottom.
  Panel height, composer position, and the 8px transcript inset are unchanged.
- Verified live: no `.chat-jump-band` element remains; the button is absolute
  and sits inside the transcript frame. The full gates pass at 999 unit tests
  and 96 e2e tests, including 13 G2 tests.

## Assistant composer and action drafts (2026-11-26)

- The assistant composer now keeps one draft per scope (global, project, or
  session). Reopening the dock or returning after a reload restores the typed
  question; a successful ask clears it, and a failed submit keeps the text so
  the reader can retry instead of retyping.
- The editable `send` or `handoff` message on an action card keeps a draft per
  action. It
  restores after a reload while the action is pending and clears after Send or
  Cancel succeeds.
- Both surfaces report `Saving draft…`, `Draft saved`, and `Draft not saved`
  through the existing 11px hint role. The composer meta row wraps at narrow
  widths. No new card, type role, spacing step, radius, or colour is added.
- Drafts reuse the existing session-draft endpoint with namespaced keys, so
  Settings → Local data counts, clears, and retains them with the other slots.
- Verified in the assistant e2e at 1280px: the Overview composer draft is
  restored after a reload, and an edited action message is restored after a
  reload and sent as edited. The composer meta row and the action card were
  reviewed at 1440, 1024, 390, and 320px in both themes: the meta row wraps at
  narrow widths, every status line stays inside the dialog, and the document
  never exceeds the viewport width. The full gates pass at 988 unit tests and 94 e2e tests, including 12 G2 tests.

## Composer density (2026-11-28)

**Files.** `apps/web/src/app/App.tsx`, `apps/web/src/app/Icon.tsx`,
`apps/web/src/styles.css`, `tests/e2e/chat.e2e.ts`.

**What was wrong.** At the 672px composer width the three inline selection
fields, the hint, and four actions could not share a row. Only the fields
wrapped, so they stacked one per row while the actions sat beside the stack;
Undo floated at the far left and the bar measured 85px for a 56px textarea.

**What changed.** One row: a context chip replaces the three fields, the
secondary actions are icon-only (bulb, paperclip, mic, undo), and Send remains
the only filled control. At 760px and below the icons collapse into `⋯` with
full text. The idle `Ctrl/⌘ Enter` hint is removed; transient status stays.

**Measured.** Bar 85px and three field rows before; 44px and one row at 1200px
and 849px after; 52px at 390px with chip, `⋯`, and Send. Icons are 32px hit
areas with 20px glyphs at stroke 2; the chip uses 12px text, an 8px radius,
symmetric 12px padding, and a down chevron. A running turn keeps zero bar
overflow at 1100, 1000, 800, and 760px.

**Verification.** The chat e2e asserts a single-row bar at 1440px, no
horizontal overflow, the three sheet fields behind the chip, the mobile menu
labels, and the two-step undo/redo path. Dark and light themes reviewed at
1440, 1024, 849, 390, and 320px.

**Sheet controls.** The Agent/Model/Reasoning selects use `appearance: none`
with a 16px down chevron inset 12px from the right edge and 40px of right
padding; the text starts at 12px. Measured: right inset 12px, vertical centre
delta 0px.

**Known follow-up.** Resolved in v1.81: the chip carries `Agent · Model` above
760px and drops the model while running below 1100px. See “Composer balance and
text Send”.

## Composer balance and text Send (2026-11-28)

**Files.** `apps/web/src/app/App.tsx`, `apps/web/src/styles.css`,
`tests/e2e/chat.e2e.ts`, `docs/prototypes/app.js`,
`docs/prototypes/styles.css`.

**What was wrong.** The v1.80 bar put the four icon actions in the right
cluster. At 1200px the 72px agent chip sat alone on the left, the actions sat
on the right, and the middle was empty. Send was still a 32px icon control on
desktop, so the primary action was the smallest target in the row.

**What changed.** The icon actions now sit directly after the chip, and the
chip carries `Agent · Model` at rest, so the left cluster is 285px instead of
184px and the leftover space is one flexible gap before Send. Send is a
88×44 text button at every width with a 12px label, 16px side padding, and no
arrow glyph. At 1100px and below the icons collapse into `⋯`, the model drops
from the chip while a run is active, Stop becomes the 44px square, and the
empty inline-tools wrapper is removed so its two gaps do not count against the
row. The chip is capped at 170px between 761px and 849px.

**Measured.** Bar 52px at every width, one row, zero overflow. 1200px idle:
chip 165px, tools 112px, Send 88×44; 1200px running: Interrupt/Queue/Steer
still fit. Before the wrapper fix, the running bar at 800px overflowed by 32px;
after hiding the wrapper and collapsing Stop it reports zero. At 390px the bar
is chip 72px, `⋯` 44px, Send 88×44. The 1440, 1200, 849, 390, 360, and 320px
states were reviewed in dark; 1200 and 390px were also reviewed in light.

**Verification.** The chat e2e asserts the chip text includes the model, the
tools start within 8px of the chip, Send is at least 88×44 with text and no
icon, and Send is flush with the bar's right edge. The running-width test
covers 1200, 1000, 800, and 760px with the model dropped below 1100px, and the
mobile test asserts the 88×44 `Steer` label beside the 44px Stop square. The
static prototype composer and the two brand screenshots use the same rules.


## Session move and reference copy (2026-11-28)

**Files.** `apps/web/src/app/TranscriptViews.tsx`, `apps/web/src/app/Icon.tsx`,
`apps/web/src/app/App.tsx`, `apps/web/src/styles.css`,
`packages/contracts/src/{sessions,common,openapi}.ts`,
`packages/providers/src/{types,opencode/adapter,openwebui/adapter}.ts`,
`packages/hub/src/{services/session-service,http/routes/sessions}.ts`,
`packages/client/src/hub-client.ts`, `packages/testing/src/fake-providers.ts`,
`tests/e2e/chat.e2e.ts`, `docs/prototypes/app.js`,
`docs/prototypes/styles.css`.

**What was wrong.** The reference lived in the Connection rows, but its copy
action was a full-width footer button detached from the value. There was no
way to move a session from the UI, so a session created in another directory
kept previewing the wrong files after the agent moved into a repo.

**What changed.** The footer `Copy reference` button is gone. The reference row
now ends with a quiet 28×28 copy control (44×44 on mobile), a 16px glyph, and a
check in the success colour for 1.5 seconds. `Move session` is a capability-
gated footer action that opens an inline absolute-path form with the provider's
known directories as suggestions; the current directory is prefilled, Escape
cancels, and the action is disabled while the session runs. The hub proxies
OpenCode's native move, preserves the transcript, and clears the session's file
root and artifact caches so previews follow the new directory.

**Measured.** At 1440px the details column is 300px, the copy control 28×28, the
reference row 56px, the move input 39px, and the form buttons 32px. The 1024px
overlay is 340px wide with the same control sizes. At 390 and 320px the copy
control is 44×44, the row 72px, the move input 44px, and the form buttons 44px.
The details panel reports zero horizontal overflow at all four widths.

**Verification.** The chat e2e asserts the old footer button is absent, the
reference control reaches its copied label, and the move form updates the
Directory row and the `Session moved.` notice. Adapter, service, and client unit
tests cover the move body, the returned session, and the capability refusal.
The prototype details panel and the brand session screenshot use the same
reference and move controls.

## Move session placement (2026-11-28)

**Files.** `apps/web/src/app/TranscriptViews.tsx`, `apps/web/src/styles.css`,
`tests/e2e/chat.e2e.ts`, `docs/prototypes/app.js`,
`docs/prototypes/styles.css`.

**What changed.** The v1.82 footer button is gone. The Directory path takes the
full row width and wraps; the quiet `Move session` text action sits on its own
line below it, right-aligned. Activating it replaces that row with the move
form. Long session names wrap in the Name row, and the Data exports align right
as a group. The rest of the Working context section stays in place, so the
project, directory, agent, and model remain visible around the form.

**Measured.** The details column is 300px at 1440px; the Move action is 28px
high below the path and the form input 39px. At 390 and 320px the action is
44px, the input 44px, and the form buttons 44px. The export links end on the
Data row's right edge. The details panel reports zero horizontal overflow at
1440, 1024, 390, and 320px.

**Verification.** The chat e2e asserts the Directory action sits below the value
with its right edge on the row, asserts the export links end on the Data row's
right edge, fills the form, moves the session, and checks the updated Directory
row and `Session moved.` notice. The static prototype and brand session
screenshot use the same placement.

## Activity glyphs (2026-11-28)

**Files.** `apps/web/src/app/Icon.tsx`,
`apps/web/src/app/activity-model.ts`,
`apps/web/src/app/activity-model.test.ts`,
`apps/web/src/app/ActivityTiles.tsx`, `tests/e2e/chat.e2e.ts`.

**What changed.** Reasoning (`think`) uses a brain glyph instead of the bulb.
Read tool steps and the assistant's `Read session` context step use an eye
instead of the file glyph. The file and bulb glyphs remain for file rows,
previews, the history tile, and the Suggest action.

**Measured.** The tile stays 49px with an 18px glyph and at most one metric.
The brain and eye were reviewed in the expanded six-step grid at 1440 and 390px
in dark and light: the grid reports no horizontal overflow, the error wash and
running dot are unchanged, and the tile labels still carry the meaning.

**Verification.** The unit test pins `think` to `brain` and both `read` and
`context` to `eye`. The chat e2e expands the activity grid and asserts the
rendered tiles include both `data-icon="brain"` and `data-icon="eye"`.

## Activity time range and composer hint (2026-11-28)

**Files.** `apps/web/src/app/assistant-meta.ts`,
`apps/web/src/app/AssistantDock.tsx`,
`apps/web/src/app/TranscriptViews.tsx`, `apps/web/src/app/App.tsx`,
`apps/web/src/styles.css`, `tests/e2e/chat.e2e.ts`.

**What changed.** The Agent activity header shows the first and last time of a
group when the group spans more than a minute. The chat grouped block uses the
first message creation and last message completion (creation while streaming);
a single-message block uses that message's bounds; the assistant dock uses the
minimum step start and maximum step end. The composer's transient status hint
now sits after the inline tools rather than in the pre-action gap.

**Measured.** At 1200px the action cluster keeps the same left and right edges
before and after `Draft saved` appears; the 60px hint starts after the inline
tools. Same-day activity ranges were reviewed at 1440 and 390px in dark and
light, including the 49px tile grid; the header reports no horizontal overflow.
A same-minute range collapses to one time, and a cross-midnight range carries
both dates.

**Verification.** Unit tests cover same-day, same-minute, missing-end, and
cross-midnight range labels. The chat e2e asserts the action cluster does not
move when the draft status appears, and the activity e2e asserts the brain and
eye glyphs render.

## In-chat editing for Open WebUI (2026-11-28)

**Files.** `packages/contracts/src/{common,messages,openapi}.ts`,
`packages/providers/src/{types,openwebui/adapter}.ts`,
`packages/hub/src/{services/session-service,http/routes/sessions}.ts`,
`packages/client/src/hub-client.ts`,
`packages/hub/src/providers/openwebui-adapter.test.ts`,
`apps/web/src/app/{App,TranscriptViews}.tsx`,
`tests/e2e/chat.e2e.ts`, `docs/interaction-contract.md`, `docs/plan.md`.

**What changed.** Open WebUI user messages gain a quiet `Edit` action. The inline
editor saves in the same chat: a new user sibling is added under the same
parent, a fresh assistant answer is regenerated, and the old branch stays
reachable through the picker. Root user messages are handled by scanning root
siblings. Attachments stay with the edited message. The branch picker now says
`Message N of M` for user branches and keeps `Response N of M` for assistant
branches. OpenCode keeps `Edit & fork`.

**Measured.** At 1440px the inline editor is 603×165, `Save & resend` is
105×32, and the branch arrows are 28×28. At 390px the editor is 305×204,
`Save & resend` is 105×44, and the arrows are 44×44. The user picker reads
`Message 2 of 2`; the transcript and editor report zero horizontal overflow.
The edit path stays in the same session and title.

**Verification.** Adapter tests cover a middle edit, a root edit, branch listing,
the regenerated answer, and the parent-child links. Service and client tests
cover the capability gate and route. The chat e2e edits a middle and a first
Open WebUI message, switches back through Previous message, and asserts no
session navigation. The branch picker labels are role-aware for user and
assistant siblings.

## Open WebUI completion streaming (2026-11-28)

**Files.** `packages/providers/src/openwebui/adapter.ts`,
`packages/testing/src/fake-providers.ts`,
`packages/hub/src/providers/openwebui-adapter.test.ts`,
`tests/e2e/chat.e2e.ts`.

**What changed.** The Open WebUI adapter now consumes completion
`text/event-stream` chunks and emits live assistant `message.created` /
`message.updated` events with accumulated text. The existing transcript
streaming state renders the caret; the final provider message replaces the live
text when the completion barrier returns. Non-SSE or empty streams keep the
previous completion path. No layout, type, colour, or control changes.

**Measured.** The live synthetic SSE fixture streams three chunks 250ms apart;
the chat e2e sees the assistant streaming state before the final text arrives.
The adapter test receives more than one live update and a final non-streaming
message with the full reply. No horizontal overflow or composer movement.

**Verification.** The adapter test covers the event sequence and final message;
the e2e test covers the transcript streaming label and the settled reply. The
fake provider only delays the `Stream delay` prompt, so other sessions keep
their normal timing.

## Activity edit diff (2026-11-29)

**Files.** `apps/web/src/app/ActivityDiff.tsx`,
`apps/web/src/app/line-diff.ts`, `apps/web/src/app/line-diff.test.ts`,
`apps/web/src/app/TranscriptViews.tsx`, `apps/web/src/styles.css`,
`packages/testing/src/fake-providers.ts`, `tests/e2e/chat.e2e.ts`.

**What changed.** The edit tool no longer falls back to Input/Output JSON. Its
old/new strings render as a compact unified diff with a file header and
`+N −M` counts. Each row has old and new line numbers, a `-`/`+` sign, and a
10% semantic wash for removed/added lines; context stays neutral. Lines do not
wrap, so long code scrolls horizontally inside the diff. An identical block
reads `No text change.`

**Measured.** At 1440 and 390px in dark and light, a four-row edit diff with one
removed and one added line measures 216px including the step chrome. The
document reports no horizontal overflow; the diff body owns any horizontal
scroll. The file header, counts, and line-number columns stay aligned.

**Verification.** Six `line-diff` unit tests cover context, replacement,
insertion, deletion, empty sides, CRLF, and line numbers. The chat e2e expands
the activity grid, opens the edit tile, asserts the file header and `+1 −1`, and
reads the removed and added lines from the rendered diff. The fake activity step
uses synthetic `auth.ts` content.

## Activity family palette (2026-11-29)

**Files.** `apps/web/src/styles.css`, `tests/e2e/chat.e2e.ts`.

**What was wrong.** The edit family shared the reasoning family's purple. The
image gold was also close to execute amber, so two adjacent warm families did
not read apart.

**What changed.** The ten chat families now use distinct hue bands: reasoning
purple, read cyan, search teal, write indigo, edit green, shell gray, execute
amber, fetch blue, subagent pink, image olive. Edit moved from purple to green;
image moved from gold to olive. Hub-only steps keep their semantic tool-family
hue because they never share a visible grid with that family.

**Measured.** Icon colors against their 6% family wash measure 6.84:1–8.59:1 in
dark and 3.92:1–5.86:1 in light, all above the 3:1 control floor. The grid was
reviewed at 1440 and 390px in dark and light with no layout change.

**Verification.** The chat e2e expands the activity grid, collects every visible
tile icon color, asserts the set has no duplicates, and asserts edit and think
differ. The existing glyph, diff, range, and streaming assertions still pass.

## Unread sessions (2026-11-29)

**Files.** `apps/web/src/app/SessionRow.tsx`, `SessionsView.tsx`,
`SessionTree.tsx`, `SessionUnreadGroup.tsx`, `session-tree.ts`,
`session-tree.test.ts`, `App.tsx`, `apps/web/src/styles.css`,
`packages/hub/src/services/session-service.ts`,
`packages/hub/src/services/session-service.test.ts`,
`packages/testing/src/fake-providers.ts`, `tests/e2e/chat.e2e.ts`,
`docs/prototypes/app.js`, `docs/prototypes/styles.css`.

**What changed.** Unread is now a read-state cue rather than title weight
alone. The Sessions page pins an `UNREAD` group above the rest: unread root
branches sort newest first, a root's unread flag moves its branch, and a
child's unread flag stays inside the family with `N unread` in the parent
meta. The rest stays newest first. The group head is a 10px accent label, a
hairline rule, and a tabular count. Each unread row keeps the 600-weight title
and adds a 5px accent dot before the accent relative time (`● 2m`); the status
dot is untouched. The chat sidebar keeps its day groups and shows the cue;
search keeps relevance order.

Watching a run now keeps it read: after a run settles with the transcript at
the bottom and the tab visible, the client marks the session read again, so the
active session does not become unread while the reader is looking at it. A
scrolled-away or hidden session stays unread.

**Measured.** At 1440 and 390px in dark and light, three synthetic sessions
(one unread, two read) render a 51px row, a 15px group head, and no page or
panel horizontal overflow. The unread time is `--accent`; the read time is
`--muted`/`--faint`. Accent contrast is 9.56:1 dark / 6.70:1 light on the panel
surface and 8.76:1 / 6.25:1 on the card surface, so the 10px label, 11px time,
and 5px dot all clear their floors. The chat sidebar shows one unread dot and
zero on the active row.

**Verification.** Unit tests cover the unread partition (order preserved, a
branch stays intact) and the child label (`N subagents · N running · N
unread`). The chat e2e serves a synthetic session page, asserts the unread
group count/order, the visible dots, the accent time, the read row without a
dot, the Root child cue, the Subagents group, and that a watched reply triggers
a read call and returns to the list read. The prototype Sessions table and
sidebar use the same group and marker.

## Sent handoff rows (2026-11-29)

- A sent handoff reads as an ordinary hub-owned message row inserted at its
  sent time instead of a card with actions. This supersedes the v1.90
  append-at-end rule; later turns follow the receipt. The role line carries a 10px
  `Handoff` label and the time; the target title uses the 12px/600 detail role,
  provider and ref use the 11px faint role, the message uses the 14px body
  role, and the footer carries the tabular sent time. The left rule is the
  semantic success colour.
- Status is not carried by colour alone: the role line says `Handoff` and the
  footer says `Sent <time>`, so the row remains readable without the success
  rule.
- Pending, sending, and failed handoffs remain action cards at the end. The
  owner still approves every outbound handoff, including a reply.
- A reply is a pending handoff in the reverse direction. `threadId` and
  `replyTo` are provenance only; there is no thread container, indentation, or
  new navigation.
- The row was reviewed at 1440, 1024, 390, and 320px in dark and light. The
  row stayed inside the transcript measure at every width; the document never
  exceeded the viewport width. The pending card remained below the row and
  kept its 44px mobile actions.
- Verified in the chat e2e: the sent row has the target, message, evidence,
  sent time, no textarea, and no Send action; it sorts before a later user turn;
  the reply route returns a pending reverse handoff with `threadId` and
  `replyTo`.

## In-app sound cues (2026-11-29)

**Files.** `apps/web/src/app/sound-cues.ts`,
`apps/web/src/app/sound-cues.test.ts`,
`apps/web/src/app/settings-sound.tsx`, `apps/web/src/app/App.tsx`,
`apps/web/src/styles.css`, `tests/e2e/chat.e2e.ts`,
`docs/prototypes/app.js`, `docs/ui-ia.md`.

**What changed.** Settings gains a device-local Sound cues panel: a master
switch, Soft/Medium/Loud volume, per-cue switches for Needs attention, Reply
finished, Error, and Message sent, and one Preview button per cue. The panel
reuses the existing settings panel, form grid, check field, select, and small
button grammar. The cues are synthesized with Web Audio in a standalone client
module; no audio files, network requests, or hub state are involved.

New attention snapshots map to one cue: blocking attention or an automation
approval is the attention tone, a new error is the error tone, and a new unread
item is the completion tone. The first snapshot is a silent baseline and
existing IDs never re-cue. Cues play only while the tab is visible; Web Push
covers hidden tabs. The first pointer or key gesture unlocks the audio engine.

**Measured.** At 1440 and 390px in dark and light the panel is 1272px and
358px wide, the document and panel report no horizontal overflow, and the four
preview buttons are 32px on desktop and wrap at 390. The preview schedules two
oscillators for the attention tone. The settings survive a reload.

**Verification.** Nine unit tests cover normalization, volume clamping,
baseline classification, attention/error/complete priority, approvals, and
resolved IDs. The chat e2e saves the device settings, previews attention
through a fake AudioContext, and reloads to assert the saved switch and volume.
The existing responsive settings sweep still reports no overflow.

## Handoff auto-approval (2026-11-29)

- One flat **Handoffs** panel in Settings, not a wizard. The master switch and
  the status chip (`Off`, `On`, `Paused`) are adjacent but separate: the switch
  owns intent, the chip reports the effective state. `Pause automatic replies`
  is a quiet secondary button and is disabled while the policy is off. There is
  no Save action; the panel applies edits after a short coalescing delay.
- Safety is carried by copy and state, not a new colour. `Off` uses the muted
  role, `On` the success role, and `Paused` the warning role. The panel
  introduces no new type size, radius, spacing step, or font family.
- The per-thread control uses the existing checkbox row. It appears on the
  pending root card and the sent root row, starts unchecked, and sits above the
  card actions so it never competes with `Send handoff`. The hint states that
  the global limits still apply.
- An automatically sent reply is an ordinary message row with a 10px `Auto`
  badge in the role line. It does not use the owner-accent background or a
  second status dot. A blocked reply keeps the normal pending-card grammar; the
  reason is 14px body text with normal text contrast, not warning-coloured
  metadata.
- The reply card stays in the replying session and names the original source as
  its target. A blocked attempt never creates an error state or drops the
  draft; the owner can edit and send it manually.
- The target receives an in-band sender envelope before the message and a
  `Handoff-ID` footer after it. The envelope names the source title and ref,
  says another agent wrote it, and records owner approval or the automatic
  policy. A manual model audit measures whether that context changes the
  target's sender, approval, reply-action, and destructive-action choices.
- Verification: the service unit suite covers off/paused, opt-in, direction-
  neutral pair budget, thread count, cooldown, TTL, reply size, token budget,
  scope, synthetic delivery fallback, manual-send accounting, and usage. The
  chat e2e enables the policy, sends an opted-in reply without an approval
  card, reads the usage view, and toggles the panel back off. Responsive review
  covers 1440, 1024, 390, and 320px in dark and light with no horizontal
  overflow. The panel reuses the existing form grid, 16px mobile inputs, and
  44px mobile buttons; the per-thread checkbox row has a 44px target.

## Assistant session creation (2026-11-29)

**Files.** `packages/contracts/src/assistant.ts`,
`packages/hub/src/services/assistant-context.ts`,
`packages/hub/src/services/assistant-service.ts`,
`packages/hub/src/services/assistant-service.test.ts`,
`packages/hub/src/services/session-service.ts`,
`apps/web/src/app/AssistantDock.tsx`, `apps/web/src/styles.css`,
`tests/e2e/assistant.e2e.ts`, `docs/design-lock.md`.

**What changed.** The global Overview assistant can propose a `create` action.
The card resolves the provider and absolute directory before showing, keeps
the title and optional first prompt editable, and creates only after the
primary confirmation. The hub validates a connected provider with the create
capability, a POSIX or Windows absolute directory, and a non-empty title. A
created session is linked from the card; a first-prompt failure keeps the
error and the new session ref. The global context carries a `PROVIDERS` block
with session counts, known directories, and create capability so the model can
name a real target instead of guessing.

The action is global-only. Project and session threads keep the existing
write scopes and do not advertise the create tool. The 24-hour action expiry,
the one-action rule, and `assistant.allowWrite` still gate it.

**Measured.** At 1440 and 390px in dark and light the create card stays inside
the assistant panel with no horizontal overflow. The provider and directory
meta wrap, the title input and prompt textarea keep the existing field
rhythm, and the mobile title field is 16px. The primary button is `Create
session`; the done state reads `Created` with an `Open session` link.

**Verification.** The assistant-service test proposes a creation from the
global thread, asserts the `PROVIDERS` prompt block and `/repo` directory,
confirms an edited title and prompt, and checks the created ref and title on
the action. The assistant e2e proposes a create card from the Overview, edits
the title and prompt, confirms, waits for `Created`, asserts the session link,
and finds the new title in the hub session list. The full gates pass at
1,114 unit tests and 115 e2e tests, including the G2 suite.

## Read-aloud (2026-11-29)

**Files.** `packages/contracts/src/settings.ts`,
`packages/hub/src/services/speech-service.ts`,
`packages/hub/src/http/routes/speech.ts`, `packages/hub/src/app.ts`,
`packages/client/src/hub-client.ts`, `apps/web/src/app/speech.ts`,
`apps/web/src/app/TranscriptViews.tsx`,
`apps/web/src/app/settings-assistant.tsx`, `apps/web/src/styles.css`,
`docs/speech.md`, `tests/e2e/chat.e2e.ts`.

**What changed.** A completed assistant message gets a quiet Listen action
when Voice output is enabled. Settings gains a fourth assistant panel with the
TTS endpoint, voice, format, speed, timeout, optional key, and a summarize
switch. One app-wide player owns playback; starting another reply or leaving
the route stops it. Audio is fetched through the hub with the normal bearer
token and played from a short-lived blob URL, so no credential appears in an
audio URL and nothing is persisted. The hub strips block code and tables,
keeps inline code and URLs, optionally asks the reply model for a spoken
summary, and reports `Spoken summary`, `Block code skipped`, or `Trimmed` in an
11px note.

**Design rationale.** Listen is a message action, not a card or a floating
player. It sits beside Copy at 28px desktop and 44px mobile, matching the
existing message-action grammar. The Settings panel reuses the assistant form
grid, check rows, masked key, and small primary Save; the new format and speed
fields use existing form-field roles. Errors stay inline because a toast would
detach the failure from the message that could not be spoken.

**Measured.** Reviewed at 1440, 1024, 390, and 320px in dark and light against
a fixture hub: the Voice output panel stays inside the settings grid with no
horizontal overflow; the format select, speed, and timeout fields wrap without
clipping; Listen, Pause, Resume, and Stop remain 28px on desktop and 44px on
mobile; the
note wraps under the actions without moving the composer. The panel and
message row introduce no type size, radius, spacing step, or colour token. The
console was clean at every width and theme.

**Verification.** Hub tests cover the disabled and unconfigured states, text
stripping, the code-skipped header, the summary path and fallback, empty
speakable text, upstream failures, and timeouts. Client tests cover blob
responses, preparation headers, and hub errors. The chat e2e enables Voice
output, opens a session, starts Listen, checks the synthesis body, and stops
the player. A live adapter check with a code block returned a 39,212-byte,
2.45-second, 24kHz mono MP3; the response reported code skipped, no summary,
`no-store`, and an unauthenticated request returned 401. A 1,671-character
request returned 1.56 MB / 97.2 seconds of audio in 9.4 seconds, so one request
covers text past the 900-character segment boundary. The full gates pass at
1,132 unit tests and 116 e2e tests, including the G2 suite.

## Spoken text preview (2026-11-29)

**Superseded by v1.98:** the separate Preview action and inline panel became
the prepared-text section of the persistent player. The v1.97 record stays as
history.

**Files.** `packages/speech/src/text.ts`, `packages/speech/src/prompt.ts`,
`packages/contracts/src/settings.ts`, `packages/hub/src/services/speech-service.ts`,
`packages/hub/src/http/routes/speech.ts`, `packages/client/src/hub-client.ts`,
`apps/web/src/app/settings-assistant.tsx`,
`apps/web/src/app/TranscriptViews.tsx`, `apps/web/src/app/speech.ts`,
`apps/web/src/styles.css`, `tests/e2e/chat.e2e.ts`.

**What changed.** Voice output now offers **Off**, **When useful**, and
**Always**. Always asks the reply model for a summary before every Listen,
including short prose; When useful keeps the existing 2,000-character and
block-code/table triggers. A quiet **Preview** action opens an inline Spoken
text disclosure with the exact prepared text and a summary/skip/trim note. It
uses the existing message-action and card grammar, scrolls at 16rem, and keeps
long URLs and identifiers inside the transcript measure.

Text preparation now keeps inline code, bare URLs, autolinks, and HTML text
content; only the backticks and tags are removed. Block code and pipe tables
remain skipped. Inline code is protected with placeholders while HTML and
Markdown are cleaned, so an inline `<div>` survives. The summary prompt keeps
inline code and links and only forbids fenced code, tables, logs, and long
identifiers.

**Design rationale.** The summary mode is a select because three states are
clearer than two dependent checkboxes. The preview is an inline disclosure
rather than a modal: it stays attached to the message, needs no focus trap,
and can remain open while the audio plays. The panel reuses `surface-2`, the
subtle border, 8px radius, 12px padding, 10px uppercase label, and 11px meta
roles; it introduces no new token.

**Measured.** Reviewed at 1440, 1024, 390, and 320px in dark and light against
a fixture hub: the Summary select wraps with the form; the Preview panel stays
inside the transcript with no horizontal overflow; its body scrolls at 16rem;
the action row keeps 28px desktop and 44px mobile targets; the console is
clean. The live hub returned `Summary used` for a short reply in Always mode,
and a no-summary preview kept inline code and URLs while dropping block code.

**Verification.** Speech tests cover inline code/URL/autolink preservation,
HTML text and alt text, the prompt draft, always-on short replies, auto-mode
short replies, and preview without an engine call. Hub and client tests cover
the preview route and response. The chat e2e saves both summary modes, checks
the persisted flags, opens the preview panel, and then plays the reply. The
full gates pass at 1,139 unit tests and 116 e2e tests, including the G2 suite.

## Persistent read-aloud player (2026-11-29)

**Files.** `apps/web/src/app/speech.ts`,
`apps/web/src/app/SpeechPlayer.tsx`, `apps/web/src/app/App.tsx`,
`apps/web/src/app/TranscriptViews.tsx`,
`apps/web/src/app/settings-assistant.tsx`,
`apps/web/src/app/settings-playback.tsx`,
`apps/web/src/app/audio-output.ts`,
`apps/web/src/app/playback-settings.ts`, `apps/web/src/styles.css`,
`packages/contracts/src/settings.ts`,
`packages/hub/src/services/speech-service.ts`,
`packages/hub/src/http/routes/speech.ts`, `packages/client/src/hub-client.ts`,
`apps/even-realities-g2/src/main.ts`, `apps/even-realities-g2/src/menu.ts`,
`apps/even-realities-g2/src/speech.ts`, `docs/speech.md`,
`tests/e2e/chat.e2e.ts`, `tests/e2e/g2.e2e.ts`.

**What changed.** Listen now prepares and plays in one flow. `/prepare` returns
a short-lived id and the exact spoken text; `/speech` accepts that id so an
Always pass is not generated twice. The separate message Preview action and
inline panel are gone.

The app-level player is a 56px bar under the topbar, 58px on mobile. It shows
the session title, state/time, a 2px progress line, Play/Pause/Replay, `Show
text`/`Hide text`, and Stop. The title opens the source session. The medium
preview is 10rem desktop and 8rem mobile, then scrolls. Non-streaming engines
synthesize in sentence segments: batch chunks cap the first at 350 characters,
the streamed first segment caps at 120 at a clause or space boundary, streamed
later segments target 400 (batch later segments target 900), and the first
plays while the next is generated. The bar reads `Part 2/5`, and the progress
line covers the sequence. Streaming engines (Qwen MP3) still stream the
formatter text into the preview but wait for the complete formatted text, then
open one MediaSource stream for the whole reply; no `Part` label appears, which
also keeps one sampling context, speaker, and pace across the whole response.
Progressive MediaSource streams report no finite duration until they close, so
the status shows elapsed time alone during playback and switches to
`elapsed / total` once the duration is known. It persists
across session and view changes. A tab-local chunk cache (12 entries, 64 MB)
makes a completed replay immediate without another prepare or audio request;
changing voice/format/speed/spoken-version settings or signing out clears it.
The hub also keeps prepared text by content and formatter settings, plus a
64 MB chunk-audio cache, so G2, reloads, or a client-cache miss do not call the
formatter or TTS again. Media Session
metadata and handlers expose the same playback to OS and headset controls. The
spoken formatter receives the full raw reply, including fenced code and
tables, and preserves its detail. It has a 4,096-token budget and a 30–60s
timeout, and is no longer capped at two to four sentences.

**Design rationale.** A floating card was rejected: at 1024 the composer is
640px centered and Details overlays the right; at 1440 Details is a column. A
floating player would cover one of them. The top strip uses shell space, never
covers content, and is predictable at 320. The medium preview is large enough
to read several lines without becoming a transcript inside a bar.

The device-local Read-aloud playback panel adds auto-speak with a headphone
status and a permission-gated check. Detection is best-effort: labels are
matched after microphone permission, and `devicechange` rechecks. Auto-speak
runs only in the visible session after a turn finishes.

G2 has no speaker-output API in its SDK. The chat menu gains `Read from here`
and `Stop reading`; it reads the assistant reply at the bottom of the visible
6-line window, then newer replies in order. Playback uses the phone's HTML
audio element and the streamed formatter, so the first complete sentence starts
phone audio while the rewrite continues. The glass footer reads `Reading
M4/10`. Stop is in the menu
on every screen while reading.

**Measured.** Reviewed at 1440, 1024, 390, and 320px in dark and light against
a fixture hub: the player bar, expanded preview, and playback panel report no
horizontal overflow; the title truncates before the controls at 320; the
player controls are 44px on mobile; the preview wraps and scrolls rather than
clipping; the console is clean. The playback panel's note and status wrap at
320. Switching to another session leaves the player visible and playing.

**Verification.** Speech tests cover prepared-id reuse, always/auto spoken-version
modes, text preparation, the detailed full-reply prompt, and preview without
an engine call. The chat e2e starts Listen, stops and replays from the tab
cache with one TTS call, switches sessions while playing, pauses/resumes,
hides/shows the preview, and stops. A formatter e2e sets Always, replays, and
asserts one formatter call and one TTS call. A chunk e2e holds the second
segment, plays Part 1/2 first, then advances to Part 2/2. The G2 e2e opens a speech menu, starts phone
playback through a fake TTS endpoint, sees `Stop reading`, and stops. Position
selection is unit-tested for the bottom visible reply, streaming skips, and
continued newer replies; headphone-label matching is unit-tested too. A live
synthetic test with a 2,202-character release brief, a code block, and a table
returned a 2,598-character spoken version (1.18× the input) after 5.5 seconds;
names, dates, numbers, code, table values, the caveat, rollback, and next
actions survived, with only unit/date normalization. A live 1,920-character
reply split into four segments (328, 563, 892, 140): prepare 3.7s, first
chunk 2.2s / 0.38MB, whole reply 13.4s / 2.20MB, so first audio began about
11.2s sooner. A repeated
1,920-character prepare went from 3.7s to 2ms with the same id; a repeated
0.38MB first chunk went from 2.2s to 2ms. The full gates pass at
1,157 unit tests and 121 e2e tests, including the G2 suite.

## Voice discovery (2026-11-29)

**Files.** `packages/contracts/src/settings.ts`,
`packages/contracts/src/openapi.ts`, `packages/hub/src/services/speech-service.ts`,
`packages/hub/src/http/routes/speech.ts`, `packages/client/src/hub-client.ts`,
`apps/web/src/app/settings-assistant.tsx`, `apps/web/src/styles.css`,
`docs/speech.md`, `docs/ui-ia.md`, `tests/e2e/chat.e2e.ts`.

**What changed.** The Voice output panel gains `Load voices` and `Preview
voice`. `Load voices` asks the hub for the configured engine's list and fills a
datalist; the voice field stays editable, so an engine without a list endpoint
still works. `Preview voice` saves the panel, prepares a short sample without
the spoken-version formatter, and plays it through a local audio element. The
sample shows a preparing state and can be stopped; leaving Settings releases
the blob URL.

**Design rationale.** Both actions are secondary. They sit in the existing
form-actions row and reuse the small-button grammar, so Save remains the only
primary action. A datalist avoids a new picker surface and keeps arbitrary
voice ids possible. The preview deliberately skips the spoken-version model so
the voice, not the formatter, is what the user hears.

**Measured.** The panel was exercised at 1440, 1024, 390, and 320px in dark and
light against a fixture hub: the document and panel report no horizontal
overflow, the action row stays inside the panel when space is tight, and the
preview control stays inside the panel at every width. No type, radius, spacing, or colour
token was added.

**Verification.** The hub test covers voice parsing, string entries, and
duplicates. The chat e2e loads two voices, confirms the datalist, previews one
voice through the fixture TTS server, asserts one synthesis call, and stops the
sample. Live, the configured engine returned 72 voices in 49ms; the preview
prepared in 5ms and its single chunk took 0.50s / 0.08MB, with a 3ms repeat.
The full gates pass at 1,157 unit tests and 121 e2e tests, including the G2
suite.

## Streamed spoken text (2026-11-29)

**Files.** `packages/hub/src/services/speech-service.ts`,
`packages/hub/src/http/routes/speech.ts`,
`packages/speech/src/stream.ts`, `packages/speech/src/prompt.ts`,
`packages/contracts/src/settings.ts`, `packages/contracts/src/openapi.ts`,
`packages/client/src/hub-client.ts`, `apps/web/src/app/speech.ts`,
`apps/web/src/app/App.tsx`, `docs/speech.md`, `tests/e2e/chat.e2e.ts`.

**What changed.** The spoken rewrite now arrives over SSE. The hub emits a
`segment` event for each complete sentence (or a clause-capped first piece),
then one `done` preview and id.
The web player starts TTS on the first segment while the formatter is still
writing, appends later segments, and grows `Part n/N` as they arrive. When no
spoken version is needed, the stream sends `done` only and the existing
prepared-id chunk path runs unchanged. If the formatter fails before the first
segment, the hub falls back to the stripped reply and marks `summaryFailed`.

**Design rationale.** The player geometry and controls do not change. The only
visible difference is that the part count can grow while audio is already
playing. Starting on the first complete sentence removes the serial wait for
the full rewrite without shortening the spoken version; it also keeps the
existing chunk cache and replay path. The first-segment floor is 40 characters
so a one-word reply does not become its own audio request.

**Measured.** The player bar, preview, title truncation, and 44px mobile
controls keep the v1.98 geometry at 1440, 1024, 390, and 320px in dark and
light. The `Part n/N` label updates in place as segments arrive; it does not
wrap or push the controls. The gated formatter e2e holds the rest of the
rewrite until the first TTS request arrives, so a batch formatter would
deadlock; the test passes and the first TTS body contains the streamed first
sentence. Live, a 702-character reply produced its first 59-character segment
in 0.73s, started audio at 2.04s, and finished formatting at 1.58s; the batch
path took 1.34s to prepare and 4.11s to first audio, so the streamed path
started about 2.1s sooner. For a 332-character single-sentence reply, the old 350 cap
took 5.65s to first audio; the 120 cap emitted 101 characters at a clause
boundary and started audio at 2.93s. A 439-character multi-sentence reply
started at 1.85s with a 52-character first segment.

**Verification.** Unit coverage includes sentence- and clause-boundary streaming, the
8,000-character stream cap, pre-segment fallback, SSE event parsing, and
text-keyed audio reuse. The full gates pass at 1,169 unit tests and 123 e2e
tests, including the G2 suite. The G2 e2e gates the formatter the same way:
the phone starts audio from the first streamed sentence or clause before the
rewrite finishes.

## Formatter retry (2026-11-30)

**Files.** `packages/contracts/src/settings.ts`, `packages/contracts/src/openapi.ts`,
`packages/hub/src/services/speech-service.ts`,
`packages/hub/src/http/routes/speech.ts`, `packages/client/src/hub-client.ts`,
`apps/web/src/app/speech.ts`, `apps/web/src/app/SpeechPlayer.tsx`,
`apps/web/src/styles.css`, `docs/speech.md`, `docs/ui-ia.md`,
`tests/e2e/chat.e2e.ts`.

**What changed.** When the formatter falls back, the expanded player preview
shows `Read without reformatting` with a quiet `Retry formatting` link. Retry
deletes the tab cache for that message, sends `refresh: true`, and asks the
formatter again. A successful retry replaces the fallback text and audio; a
second failure keeps the fallback and the retry link. The same `refresh` flag
is available on the hub prepare and stream routes, so an explicit retry cannot
hit the cached fallback.

**Design rationale.** The retry belongs to the player, not to each message,
because only the player knows the fallback was used. It is a text link in the
existing preview meta, not a new button in the bar, so the play/stop controls
and the 44px mobile targets do not move. The note remains the explanation; the
link is the action.

**Measured.** The link was checked at 1440, 1024, 390, and 320px in dark and
light. The preview meta wraps without horizontal overflow, the link stays
inside the preview, and the player bar geometry is unchanged. The link uses
the existing 11px meta size and accent color with a 2px focus ring.

**Verification.** The hub test calls the stream endpoint after a fallback,
asserts the fallback preview is cached, then retries with `refresh: true` and
asserts the formatter runs again and returns segments. The chat e2e makes the
first formatter call fail, waits for the fallback and retry link, clicks it,
and asserts the second formatter call and reformatted preview text. The full
gates pass at 1,177 unit tests and 125 e2e tests, including the G2 suite.

## Player density and clause start (2026-11-30)

**Files.** `packages/speech/src/stream.ts`, `apps/web/src/app/speech.ts`,
`apps/web/src/app/SpeechPlayer.tsx`, `apps/web/src/styles.css`,
`docs/speech.md`, `docs/ui-ia.md`, `tests/e2e/chat.e2e.ts`,
`tests/e2e/g2.e2e.ts`.

**What changed.** The read-aloud preview is collapsed by default. `Show text`
expands it and the choice is remembered. When the formatter falls back, the
collapsed bar adds a quiet `Retry` action; the expanded preview keeps the
`Read without reformatting · Retry formatting` meta. The streaming segmenter
now emits the first sentence or clause as soon as it is available, without
waiting for sentence-ending punctuation; the first segment stays capped at 120
characters.

**Design rationale.** The player is persistent shell chrome, so its text
should not push the transcript down until the listener asks. Keeping `Retry`
in the bar when collapsed preserves the recovery path without auto-expanding.
Starting on the first clause removes the last wait for the model to finish a
sentence, while the 120-character cap and focus ring keep the action compact
and accessible.

**Measured.** The collapsed bar and expanded retry meta were checked at 1440,
1024, 390, and 320px in dark and light. The document and preview report no
horizontal overflow; the bar retry is 44px on mobile and stays inside the
player; the expanded meta wraps rather than clipping. The normal preview is
absent until `Show text`.

**Verification.** The stream unit tests cover clause-level start, the first
segment cap, and the flush tail. The web and G2 gated formatter tests send only
a clause before waiting for TTS, proving audio starts before the sentence or
stream finishes. The chat e2e checks the collapsed default, the bar retry, the
expanded retry link, and the second formatter call. Live, a 332-character
single-sentence reply started audio at 2.14s: the first 52-character clause
was ready in 0.65s and the formatter finished at 1.03s. A 400-character
streamed segment synthesizes in about 6.0s, while the first 52-character
segment plays for about 11.1s, so the next chunk is ready before the first
ends. The full gates pass at
1,177 unit tests and 125 e2e tests, including the G2 suite.

## Audible loading pulse (2026-11-30)

**Files.** `apps/web/src/app/sound-cues.ts`,
`apps/web/src/app/playback-settings.ts`,
`apps/web/src/app/settings-playback.tsx`, `apps/web/src/app/speech.ts`,
`apps/web/src/app/SpeechPlayer.tsx`, `apps/web/src/app/TranscriptViews.tsx`,
`docs/speech.md`, `docs/ui-ia.md`, `tests/e2e/chat.e2e.ts`.

**What changed.** A loading phase covers the first prepare/synthesis and the gaps between read-aloud chunks. The
bar shows `Part n/N · ···` and the screen-reader status says `Loading the next
part`; there is no visible English loading label. After a 350ms initial-load or inter-chunk gap the player
plays a 392Hz pulse once per second at speech-level loudness. The pulse stops when audio resumes,
on pause/stop, or on error. The Read-aloud playback panel adds a device-local
switch, default on, and a `Preview loading pulse` button.

**Design rationale.** The user asked for language-independent loading feedback.
A low, slow pulse reads as work in progress rather than a success or error cue,
and the 350ms threshold avoids chirping on ordinary chunk transitions. The
pulse is matched to the measured speech level and uses the same Web Audio path
as the existing sound cues, so it does not add a dependency or an audio file.

**Measured.** The buffering state and pulse were checked at 1440, 1024, 390,
and 320px in dark and light. The `···` status stays in the player bar, the
preview remains collapsed unless opened, and the loading switch wraps inside
the playback panel without horizontal overflow. The held-chunk e2e asserts the
buffering phase and a synthesized pulse start before the second chunk arrives.

**Verification.** The fake AudioContext records oscillator starts; the chunk
e2e holds the second chunk for one second, sees `data-phase=buffering`, and
asserts at least one loading pulse. The shared controller has direct unit tests
for segment streaming, completion, and cache replay, and both web and G2 e2e
suites exercise it. The segmenter has a batch/stream parity test. The full gates
pass at 1,177 unit tests and 125 e2e tests, including the G2 suite.

## G2 formatter retry (2026-11-30)

**Files.** `apps/even-realities-g2/src/menu.ts`,
`apps/even-realities-g2/src/main.ts`, `docs/ui-ia.md`, `docs/speech.md`,
`tests/e2e/g2.e2e.ts`, `apps/even-realities-g2/src/menu.test.ts`.

**What changed.** When the last read used the formatter fallback, G2 adds
`Retry formatting` to the chat menu. While reading, `Stop reading` stays first
and `Retry formatting` is second. After Stop, the idle chat menu puts `Retry`
after `Read from here`. Retry shows `Retrying formatting…` on the phone and
uses the shared controller's refresh path; a failed retry keeps the fallback
and the menu entry.

**Design rationale.** The glasses menu is the only action surface, so the
recovery action belongs there rather than on a phone panel that may be in a
pocket. Stop remains first for safety. The entry appears only for a real
fallback, so normal read-aloud menus stay unchanged.

**Measured.** The menu labels are within the 32-byte limit; `Retry formatting`
is 16 bytes. The reading menu reads `Stop reading`, `Retry formatting`; the idle
chat menu reads `Stop agent`, `Scroll to the bottom`, `Read from here`,
`Retry formatting`. The G2 e2e exercises the fallback, the reading menu, Stop,
the idle retry, and the second formatter call.

**Verification.** Menu unit tests cover both retry placements and label limits.
The G2 e2e makes the first formatter call fail, reads the fallback, asserts
`Retry formatting`, stops, retries from the idle chat, and asserts the second
formatter call and the retry entry disappearing. The full gates pass at 1,177
unit tests and 125 e2e tests, including the G2 suite.

## G2 phone menu mirror (2026-11-30)

**Files.** `apps/even-realities-g2/index.html`,
`apps/even-realities-g2/src/main.ts`, `docs/ui-ia.md`,
`tests/e2e/g2.e2e.ts`.

**What changed.** The Glasses control panel adds a **Menu** button. It opens a
phone-side copy of the current contextual menu, listing the same items and
running the same handlers as the glasses menu. Choosing an item closes the
copy; `Escape` closes it and returns focus to Menu. While reading, the copy
includes `Stop reading` and, after a fallback, `Retry formatting`. Screens with
no menu show a plain no-menu note.

**Design rationale.** The native glasses menu is triggered by a hardware
gesture, so the webview had no way to inspect or trigger it. Mirroring the menu
in the phone preview makes the same actions testable and usable without adding
a second action model. The copy uses 44px rows, the panel surface, and the
existing border/radius grammar.

**Measured.** The Menu button joins the 2-column glasses control grid and keeps
the 44px mobile target. The menu panel stays inside the 720px expanded preview
width, its rows wrap, and the no-menu note does not create horizontal overflow.

**Verification.** The G2 e2e opens the phone menu, asserts the idle chat items
`Stop agent`, `Scroll to the bottom`, `Read from here`, starts read-aloud from
the copy, and confirms the glasses menu becomes `Stop reading`. The full gates
pass at 1,177 unit tests and 125 e2e tests, including the G2 suite.

## Relay composer (2026-11-30)

- The composer gets one quiet branch icon, not a new primary action. It opens a
  peer-session picker above the textarea; rows use the existing title/meta
  grammar, the current session is excluded, and selecting a row inserts
  `/relay <ref> ` without replacing an existing request body.
- The picker reuses the composer's surface, border, radius, type roles, and
  focus outline. Rows are 36px on desktop and 44px on mobile; the list scrolls
  inside 220px instead of growing the composer without a bound.
- Typing `/relay ` opens the picker without a click. Provider-prefix chips and
  filtering keep the list narrow; Arrow keys, Enter, and Escape work without
  moving focus out of the textarea. The closed picker stays closed until the
  draft changes.
- An incomplete `/relay` command is an inline send error, not a sent message.
  The expanded request is top-framed with the target identity, the source
  transcript limitation, and a closed `<oktoso-relay>` block. A pasted user body
  sits inside `<user-relay-request>` so Markdown and code fences cannot collide
  with the rules.
- Verified in the chat e2e: opening the picker, selecting a peer, sending a
  multi-line command, and reading the expanded prompt from the source
  transcript. No horizontal overflow at the reviewed widths; the picker and
  rows keep the 44px mobile target.

## Provider shells on Overview (2026-12-01)

**Files.** `apps/web/src/app/overview-shells.tsx`,
`apps/web/src/app/App.tsx`, `apps/web/src/app/TranscriptViews.tsx`,
`apps/web/src/styles.css`, `packages/contracts/src/shells.ts`,
`packages/providers/src/opencode/adapter.ts`,
`packages/hub/src/services/shell-service.ts`,
`packages/hub/src/http/routes/shells.ts`, `docs/ui-ia.md`,
`docs/design.md`, `docs/code-structure.md`, `tests/e2e/chat.e2e.ts`.

**What changed.** Overview now opens with a **Shells** panel. It lists every
running provider shell across agents, not only the open session's transcript.
Each row is command-first: 16px terminal icon, the command in mono at 11px, a
running pill, elapsed time, then provider and session metadata at 11px. The
session title is the only link in the metadata line. Output stays collapsed
behind one `Show output` action and expands into the existing 14rem mono block.
A detected URL or bare port becomes a 32px chip under the list; URL chips open
in a new tab, and a bare port stays plain rather than inventing a host.

**Design rationale.** The Overview answer order is now "what is running, what
did it cost, is the hub healthy?". A shell is live work, so it belongs ahead of
a report that can be seconds old. The panel is always present to give the
feature one predictable home, but it is quiet when empty. The row reuses the
transcript shell row's icon, mono command, status pill, and output block so
learning one surface teaches the other. Links are a separate, small block
because a command can mention several endpoints and the list should not become
a link column. Output previews are capped and labelled as the latest bytes, so
the panel never implies it has the whole file.

**Measured.** Panel spacing uses the 16/12/8/4px scale, 12px panel radius, 8px
output radius, and 999px link chips. Command and metadata are 11px; the running
pill and output note are 10px; output is 10px at 1.5 line height. Link chips
keep a 32px target and wrap. At 320, 390, 1024, and 1440px the overview has no
horizontal document overflow. The shell route maps OpenCode's location-scoped
`GET /api/shell` list plus `GET /api/shell/{id}/output`; session shell events
come from `session.shell.started` and `session.shell.ended`, while location
events map from `shell.created`, `shell.exited`, and `shell.deleted`.

**Verification.** Unit coverage checks the adapter's per-directory shell list,
output paging, event mapping, hub enrichment, and shell event fan-out. The chat
e2e renders a running fake shell on Overview, asserts its session title and
`localhost:5173` link, opens the session from the panel, and checks the four
review widths for overflow.

## Session shell indicator (2026-12-01)

**Files.** `apps/web/src/app/App.tsx`, `packages/hub/src/services/shell-service.ts`,
`packages/contracts/src/shells.ts`, `packages/client/src/hub-client.ts`,
`packages/testing/src/fake-providers.ts`, `docs/ui-ia.md`,
`docs/design-lock.md`, `tests/e2e/chat.e2e.ts`.

**What changed.** The chat's existing background chip and Details **Background**
section now include running shells from the provider's shell list, not only
`shell` parts in the loaded transcript. A shell with no transcript part still
appears as `1 shell running`; Details lists its command, running pill, and
elapsed time. The chat requests only the open session's shells and removes a
provider shell when a transcript part already represents the same native ID.

**Design rationale.** Some provider tools start commands without writing a
`shell` message part, so the transcript alone cannot answer "is something
running?". The provider shell list is authoritative, but it should not invent a
second visual language: the existing in-flow chip and Details section are
already the approved surface for live background work. Scoping the request to
the session directory keeps the indicator cheap enough to poll. The chip keeps
its 44px mobile target and the Details rows keep their 14px icon, 12px type,
running pill, and 11px elapsed meta.

**Measured.** No type, spacing, radius, or color token changed. The chip and
Details section keep the same geometry as the previous background row. The
session-scoped shell query asks one provider for one directory instead of every
provider directory. The chat polls every five seconds while a shell is live and
every fifteen seconds otherwise.

**Verification.** The chat e2e opens a session whose only running command has no
transcript shell part, waits for the background chip, opens Details, and reads
the command. Unit coverage checks session-scoped directory selection and
session-ref filtering. The full gates pass at 1,214 unit tests and 129 e2e
tests.

## Session live work (2026-12-03)

**Files.** `apps/web/src/app/LiveWorkStatus.tsx`,
`apps/web/src/app/App.tsx`, `apps/web/src/app/TranscriptViews.tsx`,
`apps/web/src/styles.css`, `apps/web/src/app/Icon.tsx`,
`packages/hub/src/services/shell-service.ts`,
`packages/hub/src/http/routes/shells.ts`, `packages/contracts/src/shells.ts`,
`packages/contracts/src/openapi.ts`, `packages/providers/src/types.ts`,
`packages/providers/src/opencode/adapter.ts`, `packages/client/src/hub-client.ts`,
`packages/testing/src/fake-providers.ts`, `docs/ui-ia.md`,
`docs/interaction-contract.md`, `docs/design-lock.md`,
`tests/e2e/chat.e2e.ts`.

**What changed.** The session chat's background row and Details **Background**
section are replaced by one status line above the composer. It expands into a
single compact panel for the selected running shell or subagent, with links,
the full command and Copy, an output or task body, Full output, Open chat, Stop,
and Next. Shell Stop now maps through a `DELETE /api/v1/shells/:id` route and
an optional `removeShell` provider method; subagent Stop uses the existing
session interrupt.

**Design rationale.** Background work is a property of the session, not a
transcript artifact. A persistent line keeps it visible without occupying the
reading column, and a single expandable unit avoids a dock or a second modal
layer. Long work text scrolls inside the panel instead of disappearing behind
an ellipsis, and multiple URLs stay equal: the inline row previews two links
while the dialog owns the complete list. The line doubles as the panel toggle,
so the surface needs no second close control.

**Measured.** The line is 32px desktop and 44px on mobile. The scroll body is
170px desktop and 150px mobile, with an 18px mask fade only while more remains
below. The panel and dialogs stay inside the composer and viewport at 1440,
1024, 390, and 320px; the 100-link dialog reports no horizontal document
overflow, and the last long URL row wraps within its own width. The command and
task labels use `--muted`, matching the Details section labels rather than the
faint timestamp role. No type, spacing, radius, or color token was added. The
2px accent focus ring is applied to the line, Copy, links, and dialog close
controls.

**Verification.** The chat e2e opens a provider-only shell, reads its command
and Copy action, pages the full output, stops a transcript-backed shell, switches
to a running subagent's Open chat, and opens a 100-link dialog at all four
widths. Unit
coverage checks the OpenCode stop request and its session directory. The full
gates pass at 1,220 unit tests and 132 e2e tests.

## Live output dialog (2026-12-05)

**Files.** `apps/web/src/app/LiveWorkStatus.tsx`,
`apps/web/src/styles.css`, `docs/ui-ia.md`,
`docs/interaction-contract.md`, `docs/design-lock.md`,
`tests/e2e/chat.e2e.ts`.

**What changed.** The full-output dialog is now a flex column with a fixed
header and footer and a scrolling body. Previously a long output made the
dialog content exceed its max height, so the footer's Copy output button was
clipped and the title wrapped. The title now stays on one line, the command is
the only truncated header item, and the footer remains inside the dialog.
While the dialog is open, it tails new output every three seconds from its
cursor, starts at the latest line, and follows the bottom until the reader
scrolls up. The links dialog inherits the same body-scroll structure.

**Design rationale.** A full-output view is a live terminal tail, not a static
export. The header and actions should stay reachable while the body grows, and
the reader should not be pulled away from older lines after scrolling up. The
five-second inline preview remains cheap; the three-second dialog tail runs
only while the dialog is open.

**Measured.** Checked at 390 and 320px with a 120-line output: the title is one
20px line, the Copy output button stays within the dialog's right and bottom
edges, the output body scrolls, the document reports no horizontal overflow,
and a line appended after open appears without reopening. Closed dialogs stay
hidden under the new flex display. No type, spacing, radius, or color token
was added.

**Verification.** The chat e2e opens a running shell's full output at 390 and
320px, asserts the title and button geometry and scrollable body, appends to a
stubbed output stream, and waits for the tail to show the new line. The full
gates pass at 1,220 unit tests and 133 e2e tests.

## Composer tool density (2026-12-05)

**Files.** `apps/web/src/app/App.tsx`, `apps/web/src/styles.css`,
`docs/ui-ia.md`, `docs/design-lock.md`, `tests/e2e/chat.e2e.ts`,
`docs/prototypes/composer-redesign.html`.

**What changed.** The composer keeps only Attach inline. Suggest, Dictate,
Undo, Relay, and Queue move into the `⋯` menu at every width. Relay is an
ordinary menu row: no first position, no special icon treatment, and no
`/relay` hint in the bar. At 1100px and below Attach joins the menu, so the
mobile bar is the context chip, `⋯`, Stop, and Send.

**Design rationale.** The bar should not encode feature importance as
placement. Relay is a low-frequency action, and keeping it as the only hidden
tool made it look special. The rule is frequency, not feature: Attach is the
one tool frequent enough to keep beside the draft; everything else shares one
overflow surface. A command palette can still expose every action later, but
it must cover all of them rather than promote Relay alone.

**Measured.** No type, spacing, radius, or color token changed. Above 1100px
the inline tool count drops from three to one. The menu row order is Suggest,
Undo, Queue, Relay, Dictate, with Attach shown only where the inline action is
hidden. The mobile bar keeps its 44px `⋯` and Stop targets and the 88×44 Send.

**Verification.** The chat e2e checks the single inline Attach, opens `⋯` for
Suggest and Undo, and keeps the relay picker reachable from the same menu.
Desktop and mobile layouts were reviewed at 1440, 1024, 390, and 320px in dark
and light with no horizontal overflow.

## Relay picker placement (2026-12-06)

**Files.** `apps/web/src/app/App.tsx`, `apps/web/src/styles.css`,
`docs/ui-ia.md`, `docs/design-lock.md`, `tests/e2e/chat.e2e.ts`,
`docs/prototypes/composer-redesign.html`.

**What changed.** The relay picker is a floating, scrollable panel above the
composer instead of an inline block inside it. It caps at 60vh on desktop and
52vh on mobile, keeps its own header, provider chips, and list scroll, and
leaves the textarea visible and focused. A bare `/relay` no longer opens the
picker; only `/relay ` or the `⋯` menu does, and deleting the space closes it.

**Design rationale.** Choosing a target is a parameter step, not a new page or
a block that displaces the draft. The old inline picker pushed the textarea
below a tall list, so the composer looked nested and the draft moved while the
user typed. A floating panel is closer to a picker anchored to the field: it
overlays the transcript, keeps the input in place, and still closes with
Escape or the X. The command-first C prototype is rejected: a palette that
still needs a second-level picker for one command is a second navigation
model, and relay is the only command that gets one.

**Measured.** No type, spacing, radius, or color token changed. The panel cap
is 60vh desktop and 52vh mobile; the list scrolls inside it, and the composer
height is unchanged when it opens. Provider chips stay one scrollable row on
mobile; rows are 44px. The draft remains focused, so Backspace edits the
command while the picker is open.

**Verification.** The chat e2e opens `/relay `, asserts the composer height
does not change, deletes the space, waits for the picker to close, and reopens
it with a space. Desktop and mobile were reviewed at 1440, 1024, 390, and
320px in dark and light with no horizontal overflow.

## Folder sidebar and Sessions page (2026-12-06)

**Files.** `apps/web/src/app/SessionsView.tsx`,
`apps/web/src/app/SessionFolderGroups.tsx`,
`apps/web/src/app/SessionRow.tsx`, `apps/web/src/app/SessionTree.tsx`,
`apps/web/src/app/session-preview.ts`, `apps/web/src/app/session-context.ts`,
`apps/web/src/styles.css`, `apps/web/src/app/settings-experimental.tsx`,
`docs/ui-ia.md`, `docs/prototypes/sidebar-c-interaction.html`.

**What changed.** Experimental C groups sessions by folder in the chat
sidebar and, while C is active, on the Sessions page. All folders start open.
A folder previews up to three active or recent roots, or one stale root as
context (later superseded by the relevant-preview rule below); the hidden roots sit behind an inline `+N` in the header that becomes
`Less` when expanded. A collapsed folder shows its root count instead. The
header is a single quiet row: sentence-case folder path, optional provider when
the list mixes providers, and the count or `+N` at the trailing edge. Hovering
the folder label adds a header tint and a 2px left guide spanning the visible
children; hovering a child only highlights that row. The guide uses a 4px gap
from the content edge and does not shift layout.

**Design rationale.** The sidebar is a switcher, not an archive. Grouping by
folder removes the repeated project string from every row and lets one folder
label carry it. The `+N` lives in the header because a trailing "more" row
looked like a session that happened to be hidden. Only the label opens or
closes a folder: expanding on hover caused accidental folds whenever the
pointer crossed the group. The Sessions page uses the same model so the two
surfaces do not teach different folder behavior; the `Subagents` scope stays a
flat audit list because it is a lineage view, not a folder view.

**Measured.** Folder headers are 24px and session rows 31px on fine pointers;
coarse pointers raise both to 44px. The folder path is 11px and rows use 14px
normal-weight titles. The collapse grid is 200ms ease-out on open and 150ms
ease-in on close. Reorder motion in the sidebar is 240ms
`cubic-bezier(0.2, 0.8, 0.2, 1)`; the list locks pointer input for the
transition with `aria-busy`, released on the last `transitionend` plus a 32ms
buffer. The Sessions page keeps its native scroll and does not lock input on
background refreshes. No type, spacing, radius, or color token was added.

**Verification.** Reviewed at 1440, 1024, 390, and 320px in dark and light with
no horizontal overflow. Coarse-pointer checks confirm 44px folder, `+N`, row,
and disclosure targets and visible folder chevrons. The sidebar and page both
preview, expand, collapse, and keep subagents nested; switching C off restores
the unread-first Sessions list. `brand:check` and `privacy:check` pass.

## Session overview rail (2026-12-06)

**Files.** `apps/web/src/app/SessionsView.tsx`,
`apps/web/src/app/SessionRail.tsx`,
`apps/web/src/app/SessionFolderGroups.tsx`,
`apps/web/src/app/session-preview.ts`,
`apps/web/src/app/attention-preview.ts`, `apps/web/src/app/InboxView.tsx`,
`apps/web/src/app/App.tsx`, `apps/web/src/styles.css`, `docs/ui-ia.md`.

**What changed.** The Sessions page uses its horizontal space for a read-only
rail instead of leaving the list in a narrow strip. Above 1320px the rail is
320px; between 1101 and 1319px it is 280px; at 1100px and below it becomes a
compact `Needs you` strip above the panel. The list itself stays one column.
The rail carries `Needs you` (blocking first, up to three), `Running now` (up to
three live sessions), and `Today` (sessions, tokens, and cost across the loaded
page). Needs rows open the exact attention item in chat; running rows open the
session; `Open Inbox` is the only handoff. In C, folder headers add a 6px
running or attention signal so a hidden request is still visible while the
folder is collapsed.

**Design rationale.** The empty space was horizontal, not vertical. Two folder
columns were rejected because they make the user scan two places for the same
kind of row. A second inbox with action buttons was also rejected: approvals
and questions would then have two mutation surfaces with separate busy and
error states. The rail is a summary, not a second Inbox. Attention rows deep
link to the existing attention card, so the action stays in one place. `Today`
is over the loaded page and says so in its tooltip rather than implying a
complete account total.

**Measured.** No type, spacing, radius, or color token was added. Rail padding
is 16px, section rules use `--border-subtle`, and rows use the 12px compact
role with 10–11px metadata. At 1440px the list is 928px and the rail is 320px;
at 1200px the list is 784px and the rail is 280px. Rail rows and running rows
use 44px targets on coarse pointers. The rail sticks 16px inside the content
scrollport. Collapsed folder headers show a 6px signal: amber for attention,
green for running, with the state in the toggle's accessible name. Open
folders do not repeat it; the row dot or attention badge is the source there.
Unread deliberately has no folder dot. Every folder header names its provider beside the path; rows stay quiet
because a folder is provider-scoped. C groups by the real workspace/project path, so
a title prefix never becomes a synthetic parent folder. C and the shipped rows
display the stored title verbatim, including a leading `Folder - ` prefix; A
and B are the only variants that lift it into the path. Regression tests cover
the title and the grouping path. Nothing is hidden when the provider and
the folder share a word. Status dots use the first title line as their reference. C rows use a 6px
dot against a 14px title on an 18.9px line, so the offset is
`(18.9 - 6) / 2 = 6.45px`; shipped rows use a 7px dot on a 21px line, so
`7px`. The Sessions page table resets the dot margin to zero, so folder rows
override it with the same line-height calculation. Tagged table rows align the
dot to the title line instead of centering across the tag line, and empty tag
rows no longer add a 4px line. Dot and first-line centers measured 0.0px apart
at 1440, 1024, and 390px in both surfaces.

**Verification.** Reviewed live at 1440, 1200, 1024, and 390px in dark and
light with no horizontal overflow. The rail sticks while the content scrolls;
the strip replaces it at 1024 and 390. A needs row opened the chat with the
attention anchor in the URL. Typecheck, 1,256 tests, `brand:check`, and
`privacy:check` pass.

## Session refresh settling (2026-12-07)

**Files.** `apps/web/src/app/session-refresh.ts`,
`apps/web/src/app/session-refresh.test.ts`,
`apps/web/src/app/SessionsView.tsx`, `docs/ui-ia.md`.

**What changed.** Live session events now use one shared trailing debounce on
both the Sessions page and the chat sidebar. A burst is coalesced into one
refresh after 1.2s of quiet. A max-wait guard refreshes a continuous stream at
most every 8s so the list cannot stay stale forever. Manual refreshes and
navigation are unchanged and immediate. The sidebar keeps a generation guard so
an older fetch cannot overwrite a newer list.

**Design rationale.** Throttling would still fire on a schedule while work is
active, so rows would keep moving every window. A debounce waits for the burst
to settle, which is the condition the user actually cares about. The max wait is
a freshness guard, not a second throttle; without it, a long-running agent
could leave the switcher stale indefinitely.

**Measured.** One refresh per settled burst; at most one refresh per 8s during
a continuous stream. The sidebar FLIP and its 272ms input lock now run once per
settled reorder instead of once per event. The Sessions page has no FLIP and
does not lock input on a background refresh. The settle delay is the smaller of
1.2s and the remaining max-wait window, so the cap is honored exactly.

**Verification.** `nextSettleDelay` tests cover the early window, the shrinking
max-wait window, and the elapsed cap. Reviewed live with no console errors; the
sidebar and Sessions page still update after quiet.

## Relay target status (2026-12-07)

**Files.** `apps/web/src/app/App.tsx`, `apps/web/src/styles.css`,
`docs/ui-ia.md`, `docs/design-lock.md`, `tests/e2e/chat.e2e.ts`.

**What changed.** A relay status line below the composer draft resolves the
target and reports `Relay to <title>`, `Choose a relay session`,
`Checking relay session…`, or a danger message for an unknown or
current-session target. A manually typed or pasted ref is checked against the
loaded peer list and, when absent, looked up through the hub. Send is blocked
for an unknown or current-session target. Selecting a session now preserves
the request body instead of appending the command itself.

**Design rationale.** The draft is the only place a manually typed target can
be wrong, and the picker is not always open. A one-line status beside the
draft keeps the target visible without adding a card, a modal, or a second
navigation model. The danger tone is reserved for a target that cannot be
used; a valid target keeps the success dot and ordinary text.

**Measured.** The line is 11px with a 6px dot and 6px gap; it adds one line of
height only while a relay command is present. No type, spacing, radius, or
color token changed. The current-session check runs before the list lookup so
the excluded self session still gets a clear message; the lookup is debounced
350ms for a manually typed ref. The picker cap uses `dvh` with a `vh`
fallback, so the on-screen keyboard shortens the panel.

**Verification.** The chat e2e selects a session by click and by keyboard and
asserts the result is exactly `/relay <ref> ` with no second `/relay`. It then
pastes a current-session ref, a valid peer, and an unknown ref, checks the
status text for each, and confirms Send shows the unknown-target error.

## Inline relay and session references (2026-12-07)

**Files.** `apps/web/src/app/App.tsx`,
`apps/web/src/app/composer-inline.ts`,
`apps/web/src/app/composer-inline.test.ts`, `apps/web/src/styles.css`,
`docs/ui-ia.md`, `docs/design-lock.md`, `tests/e2e/chat.e2e.ts`.

**What changed.** The composer picker is now caret-aware: it opens while the
caret is inside the first `/relay` target token, closes when the caret moves
into the body, and reopens the full list with the current target active when the caret
moves back into the ref. `@` at a word boundary, or `⋯` → **Reference a session**,
opens the same picker in reference mode and inserts a session ref into the
sentence without changing the destination. Selecting a session replaces only
the token, keeps the prefix and body, and is one native undo step. Pasting a
full `/relay …` command over an empty or partial command replaces it instead
of producing `/relay /relay …`. A highlight layer paints the active target
and known refs in the draft.

**Design rationale.** The relay picker used to hide as soon as any body text
existed, so a mistyped target could only be fixed by retyping the command.
Caret context is the honest trigger: the picker belongs to the target, not to
the whole message. The `@` reference path solves the actual navigation loop —
leave the chat, find the session, open Details, copy the ref, come back — without
giving a pasted ref the power to change where the message goes. Reference mode
therefore has no status line and no Send gate. The two modes share the panel,
the search, and the insertion so there is one list to learn.

**Layer order.** The prototype drew the mirror above a transparent textarea.
That preserved wrapping but made dragged selection invisible, because the
selection background sits under the mirror and the mirror text is transparent.
The implementation puts the mirror *behind* the textarea and gives it
transparent text, painting only token backgrounds and underlines. The textarea
keeps the real glyphs, caret, and selection; highlighting still follows
wrapping, scroll, resize, and the 16px mobile input size. Fenced and inline
code are excluded from reference highlighting so logs and examples are not
turned into live targets.

**Measured.** The layer reuses the textarea's 8px padding, 14px/1.5 type, and
`pre-wrap` wrapping; it switches to 16px below 760px with the input. Tokens use
a 3px radius, a 13% success or danger tint, and a 1px underline; pending uses
the muted tint and a faint rule. A known reference uses a 1px dotted accent
underline. No type, spacing, radius, color, or shadow token was added. The
status line remains the text carrier for target validity, so meaning never
depends on the tint alone. The picker keeps its 60vh/52vh cap and 44px mobile
rows.

**Verification.** `composer-inline.test.ts` covers command parsing, caret
context, email rejection, provider filtering, longest-ref matching, code-fence
skipping, and overlap between the relay token and a known ref. The chat e2e
selects a reference and checks the sentence survives, undoes the insertion,
reopens the relay picker from a caret inside the target, replaces a partial
command by paste, and asserts the highlighted token text. Desktop and mobile
were reviewed at 1440, 390, and 320px in dark and light; the wrapped ref case
was checked with a two-line token, and no horizontal overflow appeared.

## Missing workspace recovery (2026-12-11)

The workspace-recovery revision adds one persistent chat state and one recovery
dialog. It does not change the transcript reading model, the composer's normal
layout, or the Details panel structure.

**Banner.** A missing checkout uses the existing warning grammar: a 3px warning
left bar, a warning border at a 44% mix, and a 9% warm tint over `surface-2`.
The 28px warning icon sits in a circular warning tint. The title is 14px/600,
the body is 12px/1.5, and the action is the normal 36px primary button on
desktop and 44px on mobile. The banner matches the 672px composer measure and
sits directly above the composer, so the blocked action and the recovery are in
one place. It is a polite `status`, not an alert: the transcript stays readable
and nothing is announced as an error.

**Dialog.** The Move dialog caps at 480px and 90dvh with 20px padding and a
480px content measure. The close control is 32px on desktop and 44px on mobile.
The current directory is a quiet `surface-2` row with the 10px uppercase
`Missing` badge. The destination input is 40px with 12px mono text, 16px on
mobile; the combobox list is in flow, capped at 220px, with 44px option rows.
The `Recommended` badge reuses the accent tint at 10px. Below 760px the dialog
becomes a bottom sheet at 92dvh, and its actions meet the 44px floor.

**Rationale.** A missing checkout is recoverable, so it stays a persistent state
rather than a modal on open. The user may still need to read, search, copy, or
export the transcript; a scrim would block that. The dialog is the resolution
step only. The recommended destination is the parent session's directory for a
subagent and the project's main checkout otherwise, because the removed worktree
is the one place the session cannot continue. The field fills late when the
workspace directories arrive, but only while the user has not typed, so a
recommendation never overwrites a manual path. The list is in flow rather than
a floating overlay so it cannot clip the dialog actions at narrow widths.

**Accessibility.** The banner is `role="status"` and the composer points at its
copy with `aria-describedby`. The dialog is labelled and described, traps focus
natively, and returns focus to the trigger. The destination is a combobox with
`aria-expanded`, `aria-controls`, and `aria-activedescendant`; the list is a
listbox with 44px options. Escape closes the list first, then the dialog. A
relative path or the missing directory produces an inline `role="alert"` error.
No type, spacing, radius, color, or shadow token was added.

**Verification.** The chat e2e opens the missing session from search, asserts
the banner and read-only composer, opens Details at 1440px to find the `Missing`
badge, and exercises the dialog at 390px and 320px. It confirms no horizontal
overflow and a 44px action at both widths, then moves the session and asserts
the banner clears. It switches to light mode at 1024px and rechecks 1440px,
390px, and 320px. Adapter tests cover the tagged missing-location probe, an
attached checkout, a parent recommendation, and a provider without the probe;
hub tests cover enrichment, probe-failure omission, and providers that do not
advertise the capability.

## Archived workspace (2026-12-11)

**Banner.** An archived session keeps the same banner geometry but drops the
warning tone: a normal border with a stronger left rule and `surface-2`, a muted
folder icon, and no warm tint. The title is `Workspace archived`, the body says
the transcript is safe and a move resumes sending, and the primary action is
`Restore workspace`. `Unarchive` is a quiet 12px text action, 44px on mobile.
Archived is a settled state, not a warning.

**Preflight.** The archive dialog reuses the Move dialog's 480px / 20px /
90dvh geometry, 32px close control, and 44px mobile actions. It shows the
missing directory with the `Missing` badge, states that no checkout is removed
by the hub, and keeps Cancel focused. The confirm action is `Archive session`.
No type, spacing, radius, color, or shadow token was added.

**List badge.** An archived row gets a 10px uppercase `Archived` tag beside the
existing Subagent/Fork tags. The tag is neutral, uses the existing subtle border
and faint text, and is not a status dot. Archived rows suppress unread and
attention at the hub boundary and again in the row helper, so an archive is
quiet in every list that shares `SessionRow`.

**Verification.** The chat e2e opens the missing session, archives it through
the preflight, asserts the archived banner and the sidebar `Archived` tag,
unarchives back to `Workspace unavailable`, archives again, and restores through
the Move dialog. The move then clears the archive record and the banner. The
session service tests cover storing the archive, refusing a running or attached
session, overlaying it in reads and lists, unarchiving, and clearing on move.

## New session from Details (2026-12-12)

**Placement.** `New session` is the second quiet text action in the Working
context row, after `Move session`, at 28px desktop and 44px mobile. It is not in
the pinned footer and there is no topbar action. `Fork session` stays in the
footer, so the two ways to start another conversation have different homes and
different copy.

**Dialog.** The existing New session panel opens as a 680px dialog capped at
90dvh; below 760px it is a full-width 92dvh bottom sheet. The header and the
`Starting from` strip stay fixed, the field grid scrolls, and the Cancel/Create
footer stays pinned. The fields keep the two-column form grid above 760px and
collapse to one column on mobile. Title focus is explicit; the title is required
and the First prompt is optional. The dialog adds one `Starting from` strip
(provider, project, directory, agent, model) and the note “Both chats share this
checkout. Create a worktree first for genuinely parallel work.” No type, spacing,
radius, color, or shadow token was added.

**Feedback.** Creating keeps the current run alive, closes the dialog, and
navigates to the new chat. A failed first prompt keeps the dialog open with the
existing Open session / Retry prompt state. Escape, the close control, and the
scrim all return focus to the Details action.

**Verification.** The chat e2e opens Details, finds both Move session and New
session, opens the dialog, checks the prefilled provider and directory, checks
that Title owns focus, fills a title, creates, and waits for the new chat
title. The full gates cover the rest of the composer and Details behavior.

## Manual compaction (2026-12-12)

**Capability.** `compact` joins the provider capability set. Only OpenCode
advertises it; Open WebUI and Hermes report `false`, so the action is absent
there. The adapter-shaped check requires `compactSession` whenever the flag is
true, and the conformance matrix lists it beside `interrupt`.

**Placement.** `Compact context` is a quiet `btn small` in the pinned Details
footer, after `Fork session` and before `Mark read`. It is a session action, not
a composer tool, so it keeps the composer's one-row grammar and the explicit
`⋯` menu contents unchanged.

**States.** The button reads `Compacting…` while the hub request is in flight and
is disabled while the session runs, with the tooltip `Compact waits for the
current run to finish`. Success writes `Compaction queued.` to the footer's
polite notice; a hub refusal stays in that notice instead of a toast. The
transcript then paints the same live `Compacting context…` row the provider
emits for an automatic compaction, so no second compaction surface was added.

**Verification.** Typecheck and the full unit suite passes at 1,742 tests. Provider conformance
covers the capability/method pairing, the hub service tests already cover the
idle queue and the running-session conflict, and the chat e2e opens Details,
presses `Compact context`, and waits for `Compaction queued.`. The brand
screenshots were regenerated because the shared prototype source changed; no
new token was added.

## Media, diagrams, and tables (2026-12-12)

**Trigger.** A wide Mermaid flowchart could only be read by scrolling a
1976px SVG through the reading column, with no zoom and no way to expand it.
The same limitation applied to generated chart images and to wide tables, and
an inline image had no larger view.

**One viewer for three kinds.** A diagram, an image, and a wide table now open
in the same full-screen surface, so the pan and zoom model, focus handling, and
Escape behavior cannot drift between them. The pinned 52px bar carries the
title, a tabular zoom percentage, Zoom out, Zoom in, Fit to screen, and Close.
The stage pans by drag or arrow keys, zooms by wheel, pinch, double-tap, or the
buttons, and locks the page behind it. Controls are 36px on desktop and 44px on
mobile; Escape closes and returns focus to the opener. No new type, spacing,
radius, or colour token was added; the surface reuses `--bg`, `--surface`,
`--border-subtle`, `--accent`, and the existing radii and shadow.

**Two starting scales.** Diagrams and images open fitted so their whole shape is
visible: a 1500x700 diagram fits at 91% on a 1440px viewport and 22% on a 390px
one, where the user pinches or double-taps in. Tables open at 100% on a phone,
even though the whole table does not fit, because a fitted five-column table
renders 7–8px text and is no more readable than the inline copy. The Fit action
is still one tap away. Fit never upscales past natural size, so a small PNG is
not stretched and blurred.

**Inline fit, not natural size.** The first pass kept the SVG at its natural
size with a horizontal scroll, which repeated the original failure: a 1608x1442
diagram in a 638px column painted a huge cropped top-left slice and made the
message mostly empty box. The inline render is now contained by both width and
height (`max-width: 100%`, `max-height: min(56vh, 560px)`), so the same diagram
renders at 614x550 and the whole shape is visible. The Expand action is where
detail lives; the transcript is not a replacement for the viewer.

**Inline affordances.** A rendered diagram gains a quiet `Expand` action under
the panel; the panel no longer scrolls sideways. Clicking the diagram opens the
viewer too. Message images and tool-output strip images are `role="button"`
targets with a `zoom-in` cursor, Enter/Space support, and an accessible name;
image attachments and the file-preview image do the same. Tables are wrapped in
a focusable horizontal scroll region, and a `Scroll to see all columns` hint
plus `Expand` appear only while the table overflows, so a table that fits adds
no chrome. Overflow is re-measured with a `ResizeObserver`, so opening Details
or rotating a phone updates the foot.

**Rejected alternatives.** Inline wheel zoom and drag panning were rejected:
they hijack page scroll and text selection in a long transcript. Browser pinch
was rejected because it zooms the whole app rather than the artifact. A
diagram-only modal was rejected because the other two reading failures are a
PNG chart and an HTML table, and one surface covers all three. An always-visible
table Expand was rejected as permanent chrome on ordinary tables.

**Verification.** A temporary harness rendered the viewer with a 1500x700
diagram, an image, and a five-column table at 1440, 1024, 390, and 320px; both
themes were inspected at 1440 and 390px. The document reported zero horizontal
overflow, there were no console errors, wheel and keyboard zoom held the cursor
point, double-click toggled fit and 201%, Escape closed and restored the body
scroll lock, and the table opened at 100% on a 390px viewport. The inline
harness proved the diagram foot, the table foot, and both `Expand` actions at
1440 and 390px, including a table clone with all 15 cells; a second inline pass
contained a 1608x1442 flowchart to 562x504 in a 638px column at 1440px, and to
270x242 at 390px and 230x206 at 320px, with no sideways scroll and both themes
clean. Zoom math is covered by ten unit tests for fit, zoom-around-point,
clamping, and pan bounds.

**Room for improvement.** The review left these gaps rather than growing this
change:

- A message with several images has no next/previous within the viewer, and
  the viewer has no download, rotate, or original-size toggle.
- The viewer holds a clone of the SVG. Switching theme while it is open keeps
  the old theme until it is reopened; a future pass could re-render in place.
- Tables still lack a sticky header or first column, sorting, and copy-as-CSV.
  Very wide tables intentionally start at 100%, so the rightmost columns need a
  pan.
- Charts are handled as images. A chart with dense axis labels still needs a
  manual zoom; there is no chart-aware default scale.
- Code blocks keep their 200px scroll and Copy action. They do not open in this
  viewer because text reads better as selectable text than as a scaled surface.
- PDF preview still relies on the browser frame, with no zoom toolbar of its own.

## Chronological sidebar selection (2026-12-12)

**Files.** `apps/web/src/app/session-preview.ts`,
`apps/web/src/app/SessionsView.tsx`, `apps/web/src/app/session-context.ts`,
`apps/web/src/app/session-tree.ts`,
`apps/web/src/app/SessionFolderGroups.tsx`, the related tests,
`docs/ui-ia.md`, `docs/prototypes/sidebar-c-selection.html`.

**What changed.** The folder preview is the three newest roots in the existing
newest-first order, or one root for a folder where every root is stale. There is
no active-first exception. The settled active session is merged for live title,
status, unread, and attention, but keeps the list’s `updatedAt` as its sort key,
so opening it cannot move the row or its folder. On an `activeRef` change, a
deeplink resolves the folder, opens it, switches it to full only when the root
is outside the preview, expands the subagent disclosures above the target,
clears sidebar filters only when they hide it, and scrolls after the fold
transition. A normal click only changes the highlight.

**Design rationale.** Selection is navigation, not freshness. Treating the open
session as active made a row jump simply because it was opened. Strict
chronology removes the running, unread, and attention pin inside the preview,
so the order is predictable; the deeplink path handles visibility separately.
The scroll waits for the 200ms grid fold because the first frame still has the
pre-transition geometry.

**Measured.** Preview: 3 roots, or 1 when stale. Folder and row order unchanged
after selecting a root from the extra list. Deeplink to an old root: folder full,
`Less` shown, the row stayed at its chronological position and scrolled into the
766px sidebar viewport. Deeplink to a subagent: one parent disclosure expanded
and the child visible. Deeplink with a filter hiding the target: filter cleared,
folder opened, target revealed. Deeplink to a collapsed folder: folder opened.
No token changed; status dots stayed at 0.0px from the first title line.

**Scroll stability.** The sidebar list, the Sessions panel, and the folder
group container set `overflow-anchor: none`, and the FLIP layout effect saves
the list `scrollTop` and only writes it back if layout moved it. The sidebar
has no intentional scroll command. An active change reveals the target
structurally — opening a folder, showing `+N`, expanding a subagent, or clearing
a hiding filter — but leaves the scroll exactly where it is. A lower-folder
target opened from the Sessions page and a target outside the preview both stay
where the list was; the user scrolls to them. The reveal scroll uses its own 8px row margin instead of
`scrollIntoView`, so it cannot move the page.

Measured with the list at `scrollTop: 500`: selecting visible rows in two
folders, selecting an extra `+N` row, and reordering folders all left it at
500.  Opening two lower-folder sessions from the Sessions
page left the sidebar at 0 both times. The Sessions page at `scrollTop: 600`
likewise stayed at 600 after a folder reorder and an inserted group. A deeplink
to a root far below the fold revealed it with `Less`, scrolled the sidebar to
446, and placed the row 12px above the list bottom. No console errors.

**Verification.** Reviewed live with the sidebar at 1440px, in dark mode. The
prototype compares Current and Proposed with synthetic data, including old,
stale, and nested targets. Typecheck, 1,355 tests, `brand:check`, and
`privacy:check` pass.

## Sidebar reorder scroll extent (2026-12-12)

**Files.** `apps/web/src/styles.css`, `docs/visual-audit.md`.

**Symptom.** A live reorder left `scrollTop` unchanged but still jerked: the
scrollbar thumb moved and snapped back. The list appeared to scroll and
restore even though no code wrote a scroll position.

**Cause.** The FLIP animation starts a moved row at its old position with
`transform: translateY(dy)`. When a row moves upward, the inverted transform
extends past the bottom of the folder group. Transformed boxes count toward
scrollable overflow, so the list `scrollHeight` grew during the animation and
shrank again when the transition ended. At `scrollTop: 500` the measured
`scrollHeight` went `2139 → 2627 → 2139` over about 150ms while `scrollTop`
stayed at 500 the whole time. This only looked like a scroll because the
scrollbar thumb is sized from `scrollHeight`.

**Fix.** The shared folder group container (`.session-folder-groups`) now uses
`overflow: clip` with an 8px `overflow-clip-margin` for the folder rail and
focus rings. Clipping the group box keeps animated descendants out of the
scrollable overflow, so the animation cannot change the scroll extent.
`overflow-anchor: none` and the FLIP `scrollTop` check remain as guards.

**Measured.** Live event with a reversed timestamp payload, sidebar at
`scrollTop: 500` and at the bottom (`1373`): every sampled frame reported the
same `scrollHeight` and the same `scrollTop` through the 240ms animation.
Before the fix the same run reported the `2139 → 2627 → 2139` spike. A genuine
visible-set change from the refresh (a folder preview moving between 1 and 3
rows) still changes total height once, without bouncing back.

**Verification.** Reviewed live at 1440px in dark mode; the folder rail and
hover/focus states remain visible at the clip margin. Typecheck, 1,355 tests,
`brand:check`, and `privacy:check` pass.

## Delegated running mark (2026-12-13)

**Files.** `packages/contracts/src/sessions.ts`,
`packages/hub/src/services/session-service.ts`,
`apps/web/src/app/session-status.ts`,
`apps/web/src/app/SessionRow.tsx`, `apps/web/src/app/app-helpers.tsx`,
`apps/web/src/styles.css`, `docs/prototypes/session-status-family.html`.

**What changed.** A parent can be active only because a subagent is still
running; the provider reports the parent's own turn as idle. The hub still
reports that row as running, and now adds `runningSubagents` — the number of
direct subagent branches that carry the run — only when the row's own run is
not the source. A session running its own turn keeps the solid success dot. A
session upgraded by a subagent uses the same success color as a 1.5px hollow
ring on the existing dot: 7px on list rows, 6px in the folder sidebar.
The faint 3px success halo stays. Children that are executing keep the solid
dot. The accessible name reads `running in N subagents`; the visible row adds
no count and no second mark.

**Rationale.** The state changes from “this row is executing” to “the family is
executing below this row”, so the dot changes shape rather than hue. A second
status color would compete with error, a second dot would repeat the unread
grammar, and a visible count would crowd the 300px sidebar. A filled dot at
reduced opacity read as stale or disabled, and a split fill read as a rendering
artifact at 6px. The hollow ring was the only mark that stayed legible at 6px,
kept one silhouette, and did not add width. The children remain solid because
they are the sessions actually executing; the existing nesting and rail carry
the hierarchy.

**Measured.** The success ring measures 10.1:1 to 11.4:1 against the dark
sidebar, surface, and active surfaces, and 6.6:1 against the light sidebar,
above the 3:1 graphic floor. With the live session list the reported parent
rendered one `session-status-dot running delegated` at 6px in C and 7px on the
Sessions page; its accessible name read `running in 3 subagents`. The solid
running rows and the executing children were unchanged. The Sessions page and
the C sidebar showed no horizontal overflow at 1440 and 390px in both themes,
and the console reported no errors.

**Verification.** Unit tests cover the family rollup count, a parent that runs
its own turn (solid), an errored ancestor, clearing the count when the subagent
stops, the dot class, and the singular/plural accessible names. Typecheck,
1,443 tests, `brand:check`, and `privacy:check` pass.

## Blocking prompt question mark and the folder sidebar (2026-12-13)

**Files.** `packages/hub/src/services/attention-service.ts`,
`packages/hub/src/services/session-service.ts`,
`packages/hub/src/http/routes/sessions.ts`, `packages/hub/src/app.ts`,
`apps/web/src/app/session-preview.ts`,
`apps/web/src/app/session-context.ts`, `apps/web/src/app/SessionTree.tsx`,
`apps/web/src/app/SessionRow.tsx`, `apps/web/src/app/session-status.ts`,
`apps/web/src/app/SessionsView.tsx`, `apps/web/src/app/App.tsx`,
`apps/web/src/styles.css`.

**What changed.** A blocking permission, approval, or question was only in the
Inbox; the session row kept the green running dot. The hub now overlays the
blocking summary onto session list and single-session reads. The row replaces
the status dot with a 12px `?` in warning amber and weight 700. The glyph
overhangs the existing 6px slot by 3px each side, clears the title start by
2px, and keeps the 31px row height. It adds no type badge: the type and
`needs attention` stay in the accessible name and the Inbox. A root with a
prompt, or with a prompt in its subtree, is promoted to the top of its folder,
and a folder with a prompt is promoted above folders without one. The session
is not duplicated. Answering returns it to its chronological place.

**The 10px circle was illegible.** The first mark put a help circle in the
slot; the circle left the question mark about 4px tall, so it read as a
smudge. A standalone 12px mark is the largest that keeps the title start and
the row height. The 14px mark leaves only 1px to the title; a 12px dot column
with a 14px mark is the fallback if a low-density display still fails.

**Mobile Chrome alignment.** The mark first used a text glyph with
`align-self: center`. On a coarse pointer the folder row has a 44px minimum
height, while the page rule keeps the title at the row start; centering the
glyph in the 44px row put it 3.55px below the title center. Firefox at a narrow
desktop width has a fine pointer and a 31px row, so its centered glyph looked
aligned. The mark is now an SVG in a box matching the title line, start-aligned.
Measured at 390px: the glyph and title centers match exactly in both the
coarse-pointer 44px row and the fine-pointer 31px row. The SVG also removes the
font-metric variation between the two browsers.

**The folder sidebar is the only model.** The A/B/C experiment is removed: its
device-local switch, Settings panel, localStorage key, A/B row layouts, and
day-group sidebar are gone. The chat sidebar and the Sessions page always group
by the real workspace/project path. `All` and `Root` use folder groups;
`Subagents` stays a flat unread-grouped audit list. Stored titles are kept
exactly. The folder preview, `+N`/`Less`, deeplink reveal, scroll guards, and
FLIP rules are the C rules in `ui-ia.md`, now shipped rather than experimental.

**Measured.** A synthetic blocking prompt on an idle row rendered one 12px `?`,
no status dot, no badge, a 2px title clearance, and a 31px row; the row and its
folder moved first, and the accessible name read `Question needs attention`.
The overlay and accessible name were also checked live while a real question
was pending. `pnpm ui:review` captured `/sessions`, `/settings`, and a chat
route at 1440, 1024, 390, and 320px in both themes: 24 captures with no
horizontal overflow and no page errors. The Sessions page showed 12–18 folder
groups, no day groups, no experiment UI, and 31px rows. Unread and error do not
become prompts.

**Verification.** Unit tests cover the blocking summary, the API overlay, the
descendant roll-up, the attention priority, the row title, the grouping order,
and the active-session merge. Typecheck, 1,469 tests, `brand:check`, and
`privacy:check` pass. `design:check` waits for the `design-v1.123` tag on the
commit that lands this revision.

## Context capacity in the details panel (2026-12-13)

**Files.** `packages/contracts/src/messages.ts`,
`packages/contracts/src/common.ts`,
`packages/providers/src/opencode/adapter.ts`,
`apps/web/src/app/context-usage.ts`,
`apps/web/src/app/TranscriptViews.tsx`, `apps/web/src/app/App.tsx`.

**What changed.** The details panel's Usage section gains a `Context` row under
`Cost` and `Tokens`: the prompt tokens of the newest turn (fresh input plus the
cached prompt) against the model's declared window, as `619k of 1M · 62%`. The
row uses the existing label/value grammar and adds no badge, bar, or color. A
provider that reports no per-turn usage leaves the row out; a provider that
publishes no window leaves the used figure alone, with no percentage.

**Rationale.** `Tokens` was the only usage figure and it is spend: the session
total sums every turn, so a session reading 8.4M could sit in a 1M window at
half full. Spend and capacity answer different questions, and the second is the
one that explains latency and compaction. The cached prompt counts toward the
window even though it is billed cheaply, which is why the reading adds it. The
row states capacity in the panel rather than the topbar so no new surface,
width, or responsive rule was introduced; a percentage appears only when the
provider publishes a window, so a missing figure can never read as a full one.

**Measured.** With a live session the row read `619k of 1M · 62%` at 1440,
1024, 390, and 320px in both themes, 46px tall, with no horizontal overflow and
no console errors. Cost and Tokens were unchanged beside it.

**Verification.** Unit tests cover the cached prompt, cache writes, the newest
turn winning, the per-turn model lookup, the session-model fallback, absent
usage, all-zero usage, a non-positive window, and the three formats. The
adapter test asserts the per-turn tokens and the published window survive the
mapping and that a model without a window carries none. Typecheck, 1,482 tests,
`openapi:check`, `brand:check`, and `privacy:check` pass.

## Hover hold for the chat sidebar (2026-12-13)

**Files.** `apps/web/src/app/SessionsView.tsx`,
`apps/web/src/app/session-context.ts`,
`apps/web/src/app/session-context.test.ts`, `apps/web/src/styles.css`.

**What changed.** A live session refresh can move rows while the pointer is over
the chat sidebar. The sidebar now snapshots its folder order, row order, and
preview membership when the pointer or keyboard focus enters. Every session is
still replaced with live content, so status dots, question marks, titles,
unread, and relative times update in place. The existing header count carries
the held state: `2/100`, numerator accent and total faint; a blocking prompt
turns the numerator amber. There is no extra icon, badge, or rule. Hovering the
count shows the detail; clicking it applies the held order. Leaving releases
after 250ms; leaving focus releases too.

**Rules.** A session is counted only when its content changed and its live
position or membership differs, or when it is new. A status or time update that
does not reorder the row updates in place without a count. New sessions wait
for release; sessions the provider no longer reports disappear immediately. A
question on a subagent rolls up; the row keeps its held place and the count
turns amber. A manual search, provider, or status change re-snapshots the
filtered order instead of holding an old result.

**Why this shape.** The count already exists in the header, so a fraction adds
the state without new chrome. A line or icon was rejected because it adds a
second visual grammar and can shift the header. The content stays live, so the
list does not feel frozen; only the sort waits.

**Measured.** The count slot is fixed at 52px and the chat-sidebar time column
at 34px. With a live 100-session reorder while the pointer was inside, the
header height, list top, count left/width, first-row title left/width, time
left, and row heights all changed by exactly **0**. The row order was
identical; the count read `99/100`; clicking it applied the order while the
list stayed held; leaving kept the applied order. Row heights stayed 31px.
The helper tests cover structure cloning, live content merging, dropped
sessions, positions, session counts, hold content, moved versus same-position
updates, new sessions, and attention.

**Verification.** Typecheck and 1,487 tests pass. `brand:check`,
`privacy:check`, `design:check`, and the 24-capture `ui:review` matrix are
covered before release. The `design-v1.124` tag belongs on the commit that
lands this revision.

## Overview composition (2026-12-15)

**Files.** `apps/web/src/app/App.tsx`, `overview-needs.tsx`,
`overview-health.tsx`, `overview-shells.tsx`, `overview-usage.tsx`,
`metrics.ts`, `styles.css`, `scripts/ui-review.ts`,
`docs/prototypes/app.js`, `docs/prototypes/styles.css`, `docs/ui-ia.md`.

**What changed.** The Overview answered "what is running, what has this cost,
and is the hub healthy?" with six blocks of equal weight: Shells, Usage, four
runtime cards, a provider panel with its editor, a raw SSE event list, and a
diagnostics grid. Two thirds of the mobile scroll was operator surface, and the
page never said that work was waiting on the owner. It now opens with one Needs
you line, shows Shells and Usage side by side at 1320px and above, and folds
the cards, provider health, and runtime counters into one closed Hub health
disclosure. Provider editing stays on Providers.

**Why this shape.** The default route should answer the most urgent question
first. A pending approval is more urgent than a shell that has been running for
four minutes, and the hub already knows the answer; it only surfaced as a count
in the navigation rail. The strip is deliberately a summary: it has no item
rows and no approve, deny, or answer actions, so it does not become an Inbox
duplicate. The two-column split uses width that was previously empty around a
four-column table, and it keeps the table at a readable measure instead of
stretching the numeric columns 500px apart. The operator surface is closed
because it answers a question the owner asks occasionally, not on every visit;
the summary still answers it without a click, and turns amber with a dot when a
provider is down.

**Measured.** Fixture data: two running shells, eight sessions, six waiting
items (one approval, one question, two unread, two errors).

| | 1440x1000 | 390x844 |
|---|---:|---:|
| Page height, before | 1,469px | 2,893px |
| Page height, after | 946px | 1,228px |
| Operator surface, before | 653px (44%) | 1,900px (66%) |
| Needs you strip | 52px, one line | 100px, three lines |
| Shells / Usage | 574px / 676px, side by side | 358px each, stacked |
| Hub health, closed | 52px | 52px |

The Shells row keeps an 11px mono command, an 11px green running pill, an 11px
elapsed clock, and 11px provider, session, and directory metadata. Its three
actions are 11px text buttons with a 32px minimum on fine pointers and 44px on
coarse ones; the session title gets the same 44px target. The needs strip uses
the surface, 12px radius, and a 2px warning inset at the inline start; the count
is 14px/600, the breakdown is 12px muted. Hub health reuses the panel surface
and the existing detail grid.

**States.** The strip is absent at zero. Shells keeps its loading, empty, error,
partial-list, and expanded-output states, with one message per state: the head
carries the summary and the body carries the empty or loading line. The usage
panel keeps its cached revalidation, no-usage dashes, and stale-report error
note, and now says when the client walk reached its 1,000-session cap. Hub
health shows "No providers" in the summary when none are configured and names
the failure as partial when a check cannot reach a provider.

**Verification.** `pnpm ui:review` captured `/` at 1440, 1024, 390, and 320px
in dark and light against a fixture hub: no horizontal document overflow and no
console or page errors. The needs strip, side-by-side split, and closed
disclosure were also opened and inspected in both themes. The chat e2e covers
the strip, the Inbox handoff, the closed disclosure, the expanded Runtime
details, and the absence of the old event list and status grid. Unit tests
cover the needs grouping (permissions with approvals, block-first order, plural
forms), the elapsed clock, and the existing usage rollup.

**Tooling fix.** `ui:review` used Playwright's `colorScheme` to capture light,
but the app resolves `data-theme` from `oktoso-theme` in localStorage, so both
captures rendered the same theme. The harness now seeds the stored preference
with an init script before page scripts run; the light captures in this pass are
genuinely light.

## Providers state and edit (2026-12-15)

**Files.** `apps/web/src/app/providers-panel.tsx`, `App.tsx`,
`overview-health.tsx`, `SessionsView.tsx`, `styles.css`,
`packages/hub/src/services/provider-registry.ts`,
`packages/hub/src/services/provider-admin.ts`, `docs/prototypes/providers-redesign.html`,
`docs/ui-ia.md`.

**What changed.** The Providers screen was a panel titled `Providers` under a
page titled `Providers`, with a row per provider and an inline form that
appeared below the list. The only enable control was a checkbox at the bottom
of that form, and the list had no way to show that a provider was switched off.
The screen now has a page lead (`4 configured · 2 online · 1 error · 1
disabled`), a flat list whose row carries the state and the switch, and an edit
dialog with a pinned footer. Rows show version and last check, and an auth
failure shows its cause and a `Fix` action.

**Why this shape.** The default question on this screen is "are my connections
working, and can I switch one off?". Enable is a row-level toggle, not a form
field buried after six inputs, so the switch sits on the row. The facts column
uses data the hub already returned; the previous copy promised "versions and
normalized capabilities" while showing neither. The edit form is 632px tall on
a 390×844 phone; inline, its heading landed at y=643, focus went to a select at
the bottom-nav edge, and the browser never scrolled, so the form was open
without looking open. A sheet with a scrolling body and a pinned footer removes
that failure mode at every width.

**Disabled providers stop existing to the health loop.** This is a correctness
change, not styling. `ProviderRegistry.checkDue`, `checkAll`, and `check` now
ignore disabled providers; `ProviderAdminService.add` and `update` check only
when the saved provider is enabled; the web `checkProviders` skips disabled
entries while preserving them in the list. Disabling clears the stored status to
`unknown`, so no consumer can read a switched-off provider as online. The
Overview's Hub health counts enabled providers only, states `N disabled`, and
does not turn amber for a provider the owner turned off on purpose.

**Measured.** With three fixture providers at 390×844, the edit dialog opened
at y=101 and ended at y=844; `Save provider` sat at y=833, inside the viewport,
with one-column fields and a scrolling body. The row is two lines on a phone
(mark, name and address; then status, age, and `Check` / `Edit`) with a 44px
switch. At 1440 the row is one line in a 740px column: 30px mark, flexible
name/address, status, a 200px facts column, actions, and the switch. The page
lead wraps to two lines at 390 and stays on one at 1440. The provider list and
Diagnostics keep the existing two-column layout at 1100px and above.

**A shared form bug surfaced.** `.form-note` carries `grid-column: span 2`, and
the mobile reset only covered `.form-note.span-2`. A plain note inside a
one-column form created an implicit second grid track, which is why the dialog
fields split into 84px/260px columns and clipped their values. The mobile reset
now covers `.form-grid > .form-note`, and the dialog states its one-column
template explicitly.

**Verification.** Reviewed at 1440, 1024, 390, and 320px in dark and light with
`ui:review`: eight captures, no horizontal overflow, no console or page errors.
A live fixture flow disabled a provider from the row, read the API as
`enabled: false, status: unknown`, waited eight seconds, pressed `Check all`,
and the provider stayed disabled and unknown throughout; re-enabling ran one
check and returned `online`. The Overview read `2 / 2 providers online · 1
disabled · up 7m · v0.3.5`. Unit tests cover a disabled provider never being
probed by `check`, `checkDue`, or `checkAll`, the status clearing on disable,
adding disabled without a check, and re-enabling checking once.

## Design themes as CSS variables

Three exploratory design concepts now ship as selectable themes on top of the
existing semantic tokens. `html[data-theme]` keeps owning polarity (`dark` or
`light`); `html[data-design]` owns the visual system: `oktoso` (the shipped
look, also the fallback when the attribute is absent), `flight`, `broadside`,
and `prism`. Settings → Appearance stores the choice in `oktoso-design` and
applies it before the app mounts, beside the existing `oktoso-theme` key. Every
design has a dark and a light token set in `packages/ui/src/tokens.css`, so the
topbar mode toggle continues to work with any design selected.

The shared token contract gained two variables for values the old palette could
not express: `--font-display` (UI face by default, Instrument Serif for
Broadside) and `--app-backdrop` (solid canvas by default, the subtle instrument
grid for Flight Deck and the pastel mesh for Prism). Existing tokens carry the
rest of each identity: radii and shadows become square or soft, borders become
instrument hairlines or editorial rules, and accent/state colors follow the
concept. Prism also defines `--glass-bg`, `--glass-bg-strong`, and `--glass-edge`
for its frosted surfaces.

Only four kinds of component rules sit outside the variables, scoped by
`data-design` in `apps/web/src/styles.css`: Flight Deck sets mono micro-labels
and primary buttons plus a dotted transcript field; Broadside uses the display
face on titles, a double topbar rule, square chips and an ink primary button;
Prism gives chrome, panels, and the composer frosted glass, adds the indigo
gradient primary, the right-aligned reply bubble, and the gradient needs-you
strip. The default `oktoso` design leaves all of those selectors inert.

**Contrast.** Text tiers and controls were measured for all six design ×
polarity combinations: muted and faint text stay at or above 4.5:1 on their
surfaces, `border-strong` clears 3:1 on the card surface, and `--on-accent`
clears 4.5:1 on both accent and accent-strong.

**Verification.** `ui:review` gained `--designs` (defaulting to `oktoso`) and
was run against the live hub on Overview and Settings in every design at 1440px
in dark and light, plus Settings at 390px in dark and light for the three new
designs: no horizontal overflow, console errors, or page errors. A fixture hub
sweep then captured Overview, Inbox, Sessions, Search, Providers, Settings, and
Chat for every design at 1440px in dark and light, and Overview, Inbox,
Settings, and Chat at 390px in both modes: 88 captures, all with zero document
overflow and zero console or page errors. The accessibility e2e covers the
picker's names, pressed state, `oktoso-design` persistence, the Broadside
display font, mode-toggle retention, and phone-width overflow on Settings,
Inbox, Sessions, Providers, and Chat across the three new designs. The
Appearance picker wraps to one column at 390px; each option is a button with
`aria-pressed`, a preview swatch, and a name-and-description pair.

## Session artifacts (2026-12-18)

The session transcript already showed images and file edits inside collapsed Agent activity tiles, but answering "what did the agent actually look at or change in this session?" meant opening tiles one by one across a long transcript. The Artifacts panel makes the loaded activity scannable in one place: a three-column thumbnail grid for images read from tool output and a compact list of files the agent read, wrote, or edited.

**No new visual token.** The panel reuses the sidebar surface, `--border`/`--border-subtle` edges, 8px control and 4px badge radii, the 16px title / 11px metadata / 10px section-label type roles, the existing chip grammar, the 30px activity-style kind icon tile, the existing payload stub, and the shared media viewer and file-preview sheet grammar. Operation identity uses the activity family hues already shipped for read (cyan), write (indigo), and edit (green), including their light-theme overrides; warning and error still keep their semantic meaning. Images are shown as a 16:10 cover thumbnail in a 1px-subtle-bordered interactive tile, filename beneath at 11px with ellipsis, and full relative path in the title. File rows use the existing list rhythm: an icon tile, a 12px/600 filename, a mono `folder · metric` line, and a right-aligned operation label with relative age.

- **Layout.** At 1320px and above the panel is a 340px column beside the transcript, matching the Details column slot and mutually exclusive with it. At 761–1319px it is a 360px right-side drawer over a scrim starting below the topbar; at 760px and below it is a bottom sheet capped at 86dvh with 16px top radii and a safe-area inset. The three-column thumbnail grid keeps the same density at every width: 97px tiles in the sidebar and 107–120px on a phone. The All tab previews six images and seven files before `View all`; the Images and Files tabs page in batches (48 images, 50 files) with a bottom `Show N more` button after the grid or list.
- **Why a sidebar instead of a second transcript pane.** The transcript is already the permanent reading column. Artifacts is a temporary glance surface that can open over the same right-hand slot as Details, closes when the user jumps back to the chat, and does not compete with the transcript's reading width. On narrow screens the same surface becomes a drawer rather than a new route.
- **Image handling.** Image reads render from the bytes the tool returned, not a disk read, so a read of a path outside the preview roots still has a thumbnail. Thumbnails stay a pulsing image-icon skeleton with `aria-busy` until their source is near the panel viewport; an IntersectionObserver with a 160px root margin activates only those tiles, keeping large data-URL sets from decoding all at once, and recorded attachments fetch through a four-at-a-time queue. On load the image fades in; a broken or failed image shows `Unavailable`. The shared viewer keeps its pan-and-zoom model and gains a compact artifact footer plus edge pager buttons only while adjacent images exist; Left/Right traverse adjacent images in gallery mode rather than panning, with the hint line naming the keys.
- **File snapshots.** Read and write rows show the recorded text snapshot; edits render the same `ActivityDiff` unified diff as the activity step. A snapshot above 64 KB becomes the existing payload stub with an `Open` button into the full-output reader instead of mounting the bytes inline. The sheet reuses the file-preview header, path, scrolling body, scrim, and mobile bottom-sheet behavior, with a pinned footer carrying the operation, metric, age, and `Show in chat`.
- **Locate ring.** `Show in chat` expands the containing Agent activity group, scrolls the matching tile to the transcript center, moves focus to it, and paints a 2px accent inset for 2.8 seconds. It is the same inset language as focused rows and active details. A new locate clears the previous ring.
- **Focus grammar.** Opening the panel moves focus to its close control on every layout. Overlay layouts are modal (`role="dialog"`, `aria-modal="true"`), trap Tab, close on Escape or the scrim, and return focus to the Artifacts toggle. Desktop closes return focus to the toggle as well; switching to Details or Ask keeps focus on the newly activated control instead of restoring an older opener. A nested payload reader owns Escape and Tab while open. Scrollable code and diff regions are keyboard-focusable with the single 2px accent focus outline.

**Measured.** The 340px desktop panel fits six 97px thumbnails and seven file rows without panel scroll at 1440×900 with the empty preview; the 390px bottom sheet caps at 86dvh and its search field is 44px with 16px text. The topbar Artifacts label drops below 480px, leaving a 44px icon-and-count control; the title still fits at 320px. The panel has no horizontal overflow at 1440, 1024, 390, or 320px in dark or light.

**Performance.** Pure derivation was measured in Node against a synthetic 1,880-message transcript with 1,100 image reads and 100 file artifacts: a fresh `deriveSessionArtifacts` took 0.233 ms per text-only streaming upsert (median), while the per-session tracker took 0.036 ms and returned the same object identity each time; changing one image read invalidated in 0.394 ms. A production-bundle Chromium harness mounted the real memoized panel with 1,100 images and 80 files at 1440×900 and ran 100 streaming text upserts through `flushSync`: the pre-memo path (fresh artifact object + panel re-render) averaged 0.159 ms per update (15.9 ms total) plus 0.4 ms derivation (35.3 ms total); the tracker path averaged 0.005 ms per update (0.5 ms total) plus 0.036 ms tracker update (3.6 ms total). The measurement covers React render and derivation only, not network, paint, or initial mount; the production build has no React development overhead, and a development build (~20× slower on the absolute numbers) confirmed the same relative win.

**Modal semantics.** The shared media viewer, transcript file preview, and artifact snapshot sheet are native modal `<dialog>` elements opened with `showModal()`, with `::backdrop` replacing the hand-rolled scrim. The browser now makes the rest of the page inert for pointer, focus, and the screen-reader virtual cursor; e2e asserts each surface matches `:modal`, blocks programmatic focus from moving to the topbar title behind it, closes on backdrop click, and keeps nested dialogs (payload reader over snapshot) owning Escape and Tab.

**Verification.** `ui:review` ran against a local fixture hub for Overview, Inbox, Sessions, the New-session panel, Search, Providers, Settings, Chat with Details, and Chat with Artifacts at 1440, 1024, 390, and 320px in dark and light: 72 captures, zero horizontal overflow, zero console or page errors. The chat e2e covers the panel with two image reads and three file artifacts: filter chips, search, image viewer paging, the diff preview, refocus-to-activity, and a second keyboard-only test for Enter/Escape, Escape-clears-search, overlay Tab trapping, viewer paging by keyboard, preview Tab trapping, nested-focus return, locate focus, and native modal `:modal` / inert background assertions. `accessibility.e2e.ts` passes, including the updated Details close-focus path; the assistant e2e asserts the transcript preview sheet's native modal state. Unit tests cover artifact derivation, deduplication, changed-over-read precedence, relative and outside paths, and tracker identity/invalidation, and 1,508 tests pass in total.

## Markdown session-file links (2026-12-18)

A Markdown link such as `[rendered report](reports/report.html)` already
resolved to the session file through the validated route, but clicking it
always downloaded the bytes. It now opens the existing file preview sheet when
the target has a preview kind, matching the file mentions in message prose.
HTML renders in the sandboxed preview frame through the directory-scoped ticket,
Markdown renders as a document, and images, PDF, audio, and video use their
existing preview bodies.

**No new visual token.** The preview sheet, its native modal dialog, Escape and
backdrop close, focus return to the clicked link, and the mobile bottom-sheet
layout are unchanged. A session-file link without a preview kind still
downloads through the validated session-file route; unknown or out-of-scope
absolute paths stay plain links. Contexts without a preview handler keep the
download fallback.

**Verification.** The chat e2e clicks Markdown links to a synthetic
`reports/report.html` and `notes/plan.md`: the file preview sheet opens with
the matching title, the HTML frame carries `sandbox="allow-scripts"` and a
`/preview/…/report.html` ticket URL, no download event fires, and Escape closes
the sheet.

## HTML preview assets (2026-12-19)

- An HTML file with relative scripts or module scripts did not render: the frame CSP allowed only inline scripts, and module scripts/fetch in the opaque sandboxed origin lacked a CORS grant. The CSP now allows `script-src 'self' 'unsafe-inline'` and `connect-src 'self'`, and asset responses carry `Access-Control-Allow-Origin: *`; external scripts remain blocked by design.
- Root-relative assets from a built HTML file resolve to the app root, not the ticket directory. HTML tags and CSS `url()`/`@import` are rewritten to `/preview/:ticket/…` before serving. A ticket for an exact artifact outside the preview roots now also allows recorded sibling artifacts in the same directory, so an artifact HTML can load its CSS/JS without opening the whole directory.
- Verified in hub tests: an HTML ticket serves the rewritten module script and stylesheet URL, the module script and CSS asset return 200 with the CORS grant, and an unrecorded sibling is refused. The chat e2e still opens a Markdown link to the synthetic report in the preview sheet.

## Single-door Inspector (2026-12-18)

The session chat had two separate topbar controls and two separate right-slot
panels: **Artifacts** and **Details**. Only one could be open at a time, and
switching between them unmounted the previous panel, losing its filter, search,
paging, and inline form state. The single-door revision merges them into one
right-slot Inspector with a two-tab bar and one topbar **Inspector** toggle.

- **Topbar and surface.** The layers-icon `Inspector` button replaces both
  controls; its artifact count is omitted at zero and Ask stays separate.
  Above 1320px the Inspector is a 340px column, at 761–1319px a 360px right
  overlay, and at 760px and below a bottom sheet capped at 86dvh. The header
  carries the title `Inspector`, the active tab subtitle, and one close control;
  the tab bar shows `Details` and `Artifacts n`. The wrapper reuses the existing
  surface, border, chip, type, and radius tokens; Details and Artifacts content
  is unchanged.
- **Tabs and state.** A tab mounts on first activation and stays mounted while
  the Inspector is open, so the hidden tab does no fetching before it is opened,
  and the inactive one is `hidden`; the wrapper remembers each panel's scroll
  position across tab switches. Switching tabs replaces the current history
  entry instead of pushing another, so Back still closes an overlay Inspector;
  closing via the toggle, Escape, or the scrim on an overlay returns to the
  prior chat entry. Closing unmounts the panel and reopening restores the last
  active tab. Wide sessions auto-open on Details. Canonical links use
  `?inspector=details|artifacts`; legacy `?details=1` and `?artifacts=1` links
  still resolve to the matching tab.
- **Focus and keyboard.** Overlay Inspector is a labelled `role="dialog"` with
  `aria-modal="true"`, moves focus to Close inspector on open or when an open
  column is narrowed into an overlay, traps Tab across visible controls only,
  closes on Escape or the scrim, and returns focus to the topbar Inspector
  toggle. Desktop opens without moving focus and Escape closes back to the
  toggle. ArrowLeft/Right/Home/End move tab selection and focus; Escape cancels
  inline Rename or Move before closing the panel even if focus has left the
  form, and Escape in the Artifacts search field clears the query first.

**Verification.** The chat e2e adds a single-door test for the one topbar
control, tab switching with preserved filter, search, inline rename draft and
Details scroll, Escape precedence, arrow-key tab changes, last-tab reopen, and
deep links to either tab; existing artifact and Details tests now drive the
renamed Inspector controls, and the accessibility e2e verifies the overlay
modal focus trap skips the hidden tabpanel. Unit tests, accessibility e2e, and
live review at 1440, 1024, 390, and 320px in dark and light pass with no
horizontal overflow or application console/page errors.

## Artifact paging and lazy image loading (v1.131)

A live audit of a large session (141 images in the loaded window) exposed two
UX problems in the Artifacts panel. Show more worked as a counter — 48, then
96, then 141 and the control disappeared — but it sat in the section header
above the grid: clicking it appended rows below the fold with no visible
change, and once scrolled to the bottom the control was offscreen. The batch
also mounted and decoded all 48 data-URL images immediately, blocking the main
thread with 93–128ms long tasks and leaving 34MB of base64 image strings in
live `<img>` elements at 141 images.

- **Batch control.** `Show more` is now a secondary `.btn.small` below the grid
  or file list, centered in `.artifact-section-more`. Its label states the next
  batch (`Show 48 more`, or the partial remainder) and carries a screen-reader
  noun. The header keeps only `View all n` on the All preview. Clicking appends
  in place, leaves the control at the bottom for the next batch, and removes it
  when everything is shown. The polite status line reports shown/matching
  counts (`Showing 48 of 141 images`) and updates after each expansion.
- **Lazy thumbnails.** An IntersectionObserver rooted at the scrolling panel
  body with a 160px margin activates tiles only as they approach the viewport;
  offscreen tiles render a pulsing image-icon skeleton on `--surface-3` with
  `aria-busy`. Once active, direct data URLs get their `src` and decode, while
  recorded attachments fetch through a four-at-a-time queue. Loaded images fade
  in over 140ms; decode or fetch failures become `Unavailable`. Reduced motion
  removes the fade and pulse.
- **No new visual tokens.** The skeleton reuses the transcript skeleton pulse
  and existing surface/faint tokens; Show more reuses the existing secondary
  button. The active Inspector tab now mounts its panel on the same render as
  the tab click.

**Measured.** On the same live 141-image session, `View all` went from 1,054ms
with three long tasks (93–128ms) to 67ms with no long tasks; only 27 of 48
thumbnails were assigned/decoded until scrolled. Each Show more click took
60ms with 39 of the new tiles still skeletons; at 141 images, 90 images
(20.1MB of data URLs) were assigned instead of all 141 (34.1MB). `ui:review`
captured the live Artifacts Inspector at 1440, 1024, 390, and 320px in dark
and light (8 captures, zero overflow, page, or console errors; 6 compact
thumbnails in each capture).

**Verification.** Chat artifact e2e (3 tests) covers compact All preview,
bottom Show 48 more, offscreen skeleton/`aria-busy`, scroll-triggered load,
partial final batch Show 4 more, status counts, and the Files tab batch; the
existing artifact viewer, preview, and keyboard tests and accessibility e2e
pass. `ui:review` and `brand:screens` were re-run with this stylesheet change.


## Reply suggestion surface split (2026-12-19)

The Settings assistant grid adds a fourth endpoint panel: **Reply assistance ·
Even G2** follows the web Reply assistance panel and reuses the same form grid,
check fields, model datalist, masked key, and `form-actions` row. Its
`Use separate reply settings for Even G2` checkbox folds the G2 fields away
until split is wanted; the collapsed state is one note line, not a disabled
form. The panel copy makes clear that the split applies only to the Even G2
webview; web reply suggestions and speech formatting remain on the web reply
config. The web panel keeps the existing `Reply assistance` heading and controls.
No type, spacing, radius, colour, or responsive token changed. The G2 badge
reads `inherits web`, `separate`, or `key saved`, matching the existing
`server-side` / `key saved` grammar. The panel uses the same stacking and
44px mobile targets as its neighbours.

**Verification.** `pnpm ui:review` captured `/settings` at 1440, 1024, 390, and
320px in dark and light: 8 captures, zero horizontal overflow, zero page or
console errors. An expanded G2 split at 1440 and 390px reported zero overflow
and rendered the G2 model datalist. The G2 e2e suite (26 tests), the targeted
web settings e2e, and the full 1,513-test unit suite pass.


## Settings sections and save feedback (2026-12-19)

Settings now opens on a sticky five-tab strip (`General`, `Assistant`,
`Notifications`, `Automation`, `Data`) using the existing chip surface. Each
tab shows only its own panels while inactive panels stay mounted hidden, so a
half-edited form survives a tab switch. The strip reuses the accent active
chip grammar, wraps at narrow widths, and sits on the canvas background with a
subtle bottom rule; no type, spacing, radius, colour, or shadow token changed.

Form footers now carry one compact state beside the actions: `Unsaved changes`
in warning tone, `Saving…`, a saved notice in success tone, or the action error
in danger tone. The old section-bottom notice is gone. Handoffs, Sound cues,
Read-aloud playback, Notifications device actions, Local data cache and
retention rows, and Automation panels report their own status at the action.
Appearance and the device-local panels say they save automatically.

**Verification.** `pnpm ui:review` captured all five sections at 1440 and 390px
in dark and light (20 captures, zero horizontal overflow, zero page or console
errors). An interaction pass confirmed `Unsaved changes` -> saved feedback for
reply assistance, cache, handoff policy, notification routing, sound cues,
playback, and automation actions, and that an unsaved edit survives switching
tabs. Unit tests cover the canonical settings route, and the targeted settings
e2e tests cover voice output, notifications, sound cues, local data, automation,
and handoffs.


## Windowed transcript and keystroke isolation (2026-12-19)

A live audit confirmed the transcript mounted every loaded message and activity
group; loading one older page could take a page from 3,444 to 5,500+ elements,
and the DOM continued growing with each older page. The transcript now windows
top-level rows in a `.chat-timeline` container: rows within a 600px overscan
mount, unmounted ranges become height-measured spacers, and rows with keyboard
focus, active editing, or a deep-link/artifact target stay mounted as separate
segments.

- **Layout and preservation.** Row heights are measured before paint and on
  `ResizeObserver` changes, keyed by item key. A keyed anchor (key + viewport
  delta) preserves reading position across older-page prepends and height
  corrections; bottom-follow only runs while the reader is already at the
  bottom and is suppressed for locate/deep-link navigation. Height caches clear
  on width changes. The `.chat-row`/`.chat-timeline` wrappers preserve the
  640px measure, date-separator spacing, and last-row bottom inset.
- **Keystroke isolation.** Composer auto-grow now uses CSS
  `field-sizing: content` where supported, with the previous JS sizing gated to
  unsupported browsers. Single-line typing no longer runs the layout effect,
  writes textarea style height, or reads `scrollHeight`. A temporary render
  probe (`window.__OKTOSO_TRACE_TRANSCRIPT_RENDERS__`) proves
  `TranscriptTimeline` does not render during typing.

**Measured.** On a synthetic 180-message transcript the mounted panel dropped
from 183 direct children / 3,444 descendants to 3 direct children / 204 panel
elements (9 `.chat-row` rows) at the bottom window. Before the composer change,
each character added two textarea style writes, a `scrollHeight` read, and
~1.7–2ms layout with `LayoutCount` +3; after, single-line characters report 0
DOM mutations, 0 JS `scrollHeight` reads, 0 style writes, unchanged panel
geometry/scroll position, and only the browser's native textarea layout
(`LayoutCount` +1, ~0.2ms). Newline growth still changes the transcript viewport
by 2px and keeps bottom pinning.

**Verification.** `transcript-window.test.ts` covers offsets, ranges, spacer
segments, pinned rows, anchors, and message indexes. New chat e2e coverage
includes the paginated 420-message anchor/focus test, offscreen deep-link
centering, offscreen artifact locate, and the 180-message keystroke probe
(zero transcript renders, mutations, layout reads, style writes, or geometry
changes). Existing chat/accessibility suites and `ui:review` were re-run.


## Settings search, progressive disclosure, and G2 config scope (2026-12-19)

- The Settings toolbar now carries a search pill beside the section tabs. It
  matches titles, descriptions, labels, and panel text across all five sections
  and lists `Section · Panel` results; choosing one switches tabs, scrolls the
  panel into view, briefly outlines it with the accent ring, and focuses its
  heading. Enter opens the first result and Escape clears.
- Disabled features hide their configuration: endpoint forms show only the
  enable control and Save until enabled; Notifications hides push, devices, and
  routing details while off; sound cues hide details while off; Handoffs and
  Automation hide policy/configuration bodies while off; local cache hides
  retention fields while off; read-aloud playback appears only with Voice
  output enabled. No new tokens were introduced.
- The **Reply assistance · Even G2** panel is gone from the hub web Settings.
  The G2 reply override now lives in the Even G2 webview's collapsed
  **Reply suggestions** panel and writes only its own config through the
  dedicated `reply`-scoped route. The hub web Settings no longer mentions Even
  G2.

**Verification.** `pnpm ui:review` captured all five sections at 1440 and 390px
in dark and light (20 captures, zero horizontal overflow, zero page or console
errors) with `hasG2: false` on every Settings capture. An interaction pass
confirmed search across sections, tab switching, search-result reveal, and the
G2 webview Reply suggestions save/reload flow.

## Transcript hardening (v1.133)

- **Anchor restoration.** A keyed `{key, delta}` anchor is written to the
  history entry's session storage on scroll and on route save, and restored on
  reload and back/forward; pixel restoration remains the fallback when that row
  is not in the loaded window. Restoration is tracked per entry so a
  same-session Inspector push keeps each entry's own anchor, and a wide-screen
  Inspector auto-open replace on cold reload does not cancel restoration. The
  saved pixel hook now attaches its scroll listener once the session DOM is
  ready (`ready` dependency), so the fallback survives cold loads too.
- **Pinning and resize.** Open Activity step rows join focus, editor, locate,
  and deep-link rows as pinned segments. Panel width changes clear the height
  cache while preserving the reading row's viewport offset.
- **Loaded-history ceiling.** Prepend, lookup, refresh, and live-upsert state
  updates all trim to at most 5,000 loaded messages, and each older-page fetch
  requests only the remaining allowance. At the cap the top control switches to
  `Earlier messages aren't loaded in this view. Reload the session to reset the
  loaded history.`, the focus bar drops its `Load older` action, and no further
  older-page fetches occur.

**Verification.** The windowed transcript e2e suite now runs 8 tests, adding
per-entry restoration across a same-session Inspector push and a bare-URL
reload without `?inspector`; the ceiling test now fills incrementally with a
150-message final page and verifies the exact 5,000 cap. `scroll-store.test.ts`
adds 3 anchor persistence-validation tests. The full unit and
accessibility/assistant e2e suites pass.

## Activity image thumbnails (v1.134)

The earlier `session-work-review` prototype showed image reads as mini
thumbnails in the collapsed Agent activity strip and as image tiles when
expanded; production now matches it without adding a provider endpoint.

- **Collapsed strip.** An 18×11px rounded 16:10 thumbnail replaces the 4px
  colour square for a step whose tool output returned image content, keeping the
  strip `aria-hidden`. Image dots align with the 3px gap used by the prototype.
- **Expanded tile.** A 72px-wide tile shows the 16:10 preview, metric, status
  dot, and a `×N` badge for multi-image tool outputs (distinct collected images,
  up to six); the tile remains a button in the existing arrow-key grid and its
  accessible label names the filename and image count, with a composed title.
- **Shared image pipeline.** The Artifacts panel's IntersectionObserver
  (160px margin) and four-at-a-time fetch queue were extracted to
  `image-loading.ts`; both the panel and activity thumbnails use them. A
  thumbnail shows a pulsing image-icon skeleton until loaded, fades in with the
  existing 140ms transition, and uses a static glyph when unavailable or under
  reduced motion. Data URLs resolve directly; provider attachments/session files
  retain the existing authenticated fetch path.

**Measured.** On the synthetic artifact fixture, both returned images render
as collapsed dots and expanded image tiles with `naturalWidth > 0`; the shared
observer prevents offscreen rows from mounting or decoding images because the
windowed transcript only mounts nearby activity rows. No new layout shift is
introduced beyond the prototype-specified strip/tile sizes.

**Verification.** `activity.test.ts` adds preview extraction and bare-text image rejection coverage; the new
chat e2e "activity mini thumbnails" verifies collapsed dots, hidden decorative
role, loaded thumbnails, expanded image tiles with filenames, multi-image
badges and accessible counts, and opening the step panel. Existing agent-activity, artifact, locate,
accessibility, and assistant e2e suites pass.


## Lazy transcript derivations (v1.135)

Older loaded pages now stay cheap to prepend beyond mounting fewer DOM rows.

- **Activity steps mount lazily.** `groupTranscript` no longer derives steps
  while grouping messages; the activity row derives and caches them when it
  mounts. Grouping still classifies rows and builds date separators so offsets,
  anchors, and message lookup work identically. Mixed message step runs use a
  per-parts cache.
- **Artifacts derive on demand.** The topbar `Inspector` count and Artifacts
  tab count come from a cheap incremental tracker that caches each message's
  unique artifact identities and diffs message identities on change; an
  older-page prepend only indexes the older page. Full artifact derivation
  (snapshots, diff metrics, sorting) waits until the Artifacts tab is mounted.
  The existing panel controls, paging, viewer, and `Show in chat` behavior are
  unchanged.
- **Stable resource inputs.** Artifact-path and subagent-ref trackers cache
  per-message contributions, diff the changed message region, and keep the
  same array identity when the set is unchanged. Resolved artifact paths are
  reused per directory instead of re-resolving every message on each update.

**Measured.** A synthetic 5,000-message fixture in Node (4,800 loaded plus a
200-message older page) measured a warmed older-page prepend at 1.414 ms for
full artifact re-derivation versus 0.065 ms for the incremental count tracker,
and 0.274 ms for brute artifact-path resolution versus 0.072 ms for the
incremental path/ref trackers. No visual or layout token changed.

**Verification.** Unit tests cover lazy activity grouping and cached step
runs, count parity across prepends, edits, removals, and directory changes,
and content-stable path/ref trackers. Chat e2e adds an older-page artifact
flow (topbar count after prepend, then the Artifacts tab derives the thumb on
demand), while the existing windowed transcript, activity thumbnails,
artifact, locate, accessibility, and assistant suites pass.

## Sessions page and mobile hold (v1.136)

- **Why the page and phone needed the same hold.** At 760px and below the chat
  sidebar is hidden, so the Sessions page is the phone's session home. Live
  provider updates could reorder its folder groups while the reader was
  halfway down the list. The Sessions panel now holds with the same model as
  the chat sidebar: pointer or focus anywhere inside the panel, plus a scroll
  hold whenever the page is away from the top. The sidebar's pointer handlers
  already covered the full panel; both now share one hook and one set of
  hold-state helpers.
- **Sticky head and existing count.** The `All sessions` head sticks to the
  top of the scrolling region (`top: 0`, full panel width, opaque surface;
  Prism reuses its frosted glass tokens). The existing subtitle count switches
  to the held fraction with accent numerator, faint total, and amber attention
  numerator. The fraction reserves the denominator's digit width so adding a
  digit to the pending count does not move the following text or wrap the
  head. The `+N`/Less control and scope chips remain inside the same head.
- **Fixed geometry.** Both folder-list surfaces pin the time column to 34px so
  status, title, attention glyph, and relative-time updates do not move the
  title's left edge, row height, or width. The live synthetic check measured
  row height 30.9px, time slot 34px, and zero deltas for the panel head,
  panel width, title start/height, and row geometry across folder reorders and
  content updates; the head stayed pinned at the scroll region top on mobile.
- **Behavior boundaries.** New sessions wait for release; deletions disappear
  immediately; blocking prompts turn the numerator amber. Clicking or tapping
  the fraction applies the held order and starts a fresh baseline while the
  surface stays held. Leaving the sidebar or panel releases after 250ms;
  returning the Sessions page to the top releases immediately. Manual Search,
  provider/status filters, scope, Show archived, Refresh, and Load more
  re-snapshot the live order. The flat `Subagents` audit list never holds.
- **Prototype.** `sidebar-hover-hold.html` switches between the rendered chat
  sidebar and the Sessions page, with a scrolled panel showing the sticky head,
  scroll hold, and tap-to-sort alongside the existing sidebar controls.

**Verification.** Synthetic live-update Playwright checks covered the desktop
Sessions panel (fraction held at 2/18, attention amber, applied sort, 250ms
leave release, Subagents live), the 390px scroll hold (sticky head, return to
top release, scope switches), and the chat sidebar hold from its header and
footer regions (order held at 1/18, applied sort, 250ms release). `ui:review`
ran 56 captures across overview, inbox, sessions, new-session dialog,
providers, settings, and search in both themes at 1440/1024/390/320px with zero
horizontal overflow and zero page or console errors. The prototype was
smoke-tested in Chromium at desktop width.

## Relevant folder previews (v1.137)

- **Why the old rule missed.** Previewing the newest three roots whenever any
  root in the folder was recent let old rows fill unused slots; a folder with
  fewer than three recent roots showed four-day-old quiet sessions. A folder
  with no recent roots still forced one stale root as context. Meanwhile a
  fourth very recent root in a busy folder, or an old root promoted by
  attention, sat behind `+N` while old rows elsewhere stayed visible.
- **New rule.** A root is in the preview when its branch has activity within
  24 hours, it or a descendant needs attention, it or a descendant is running,
  or the root is unread. All relevant roots are shown in the folder's existing
  order with no three-row cap. Old quiet roots stay behind `+N`; an old-only
  folder shows its header and hidden count but no stale context row. Expanding
  `+N` reveals the old roots and `Less` collapses them again.
- **Surface parity.** The rule lives in `previewFolderNodes` so both the chat
  sidebar and Sessions page (All/Root folder groups) pick it up; the flat
  Subagents list is unchanged. Folder headers, `+N`/`Less`, accessibility
  names, row height, and the fixed 34px time slot are unchanged; the existing
  deeplink reveal still opens `+N` for hidden old roots without reordering.
- **Prototype.** `sidebar-hover-hold.html` now includes old sample rows in
  each folder (hidden behind `+N` initially) that move into the preview when
  the live update refreshes them; `sidebar-c-interaction.html` and
  `sidebar-c-selection.html` follow the same relevant-preview rule.

**Verification.** Unit coverage in `session-preview.test.ts` covers uncapped
recent roots, old-only folders returning no rows, recent-first relevance,
old attention/running/unread visibility, recent child activity for an old
parent, and no open-row insertion. The synthetic Playwright check confirmed
the rendered rows and `+N`/`Less` behavior on both the Sessions page and chat
sidebar with no page errors. Typecheck and the full unit suite passes at 1,742 tests.


## Connection status placement (2026-12-19)

The topbar no longer carries a `Live` / `Reconnecting` / `Offline` text pill.
Connection state is a 7px semantic dot in the sidebar footer with a hover title
and an accessible `Hub connection: <state>` name, and a compact bottom status
bar on Overview (`Hub connection`, state, detail, and optional `N queued`
chip). The dot uses the existing success/warning/danger semantic palette and
the bar reuses the panel surface, border, radius, and text roles; no new type,
spacing, radius, or colour token was added.

**Verification.** `pnpm ui:review` captured Overview, Inbox, Sessions, Search,
Providers, Settings, and chat at 1440, 1024, 390, and 320px in dark and light:
no horizontal overflow and no page or console errors; the topbar carries no
connection chip at any width. The Overview triage e2e asserts the connection
bar and the named sidebar dot are present and the topbar status is gone.

## Dedicated spoken formatter (2026-12-20)

**What changed.** Spoken-version formatting no longer depends solely on the
web Reply assistance model. `speech.formatter` is an optional dedicated
endpoint/model/key/thinking/timeout override; when unset, `SpeechService`
inherits the web `reply` config as before. The Voice output panel adds a
`Spoken formatter` select (`Reply assistance model` or `Dedicated formatter
model`, shown when Spoken version is not Off). Choosing the dedicated option
reveals fields in the existing form-grid grammar for thinking, base URL,
model, timeout, masked key, plus a `Load formatter models` action; the
inherited state names when Reply assistance is currently off. `formatter:
null` clears the override. The API view exposes the effective source and
values; keys are sealed and the model-list target accepts
`speech-formatter`. Prepared-text cache keys include the resolved formatter
endpoint/model/thinking mode.

**Verification.** Unit and app tests cover inheritance, custom overrides,
sealed key migration, clearing to inherit, model listing, and formatting with
Reply assistance disabled; OpenAPI is regenerated. The existing voice-output
e2e and unit suites cover the panel and streaming formatter paths.

## Dedicated-only spoken formatter (2026-12-21)

**What changed.** Spoken-version formatting now always uses the dedicated
`speech.formatter` endpoint, model, key, thinking mode, and timeout. Reply
assistance and its Even G2 override are no longer inherited. The Voice output
panel removes the `Reply assistance model` / `Dedicated rewrite model` source
selector and always shows the dedicated rewrite fields when Spoken version is
not Off. The API view drops the formatter `source` field and reports `enabled`
only when a dedicated formatter endpoint and model are configured. The
`speech-formatter` model-list target uses only the dedicated formatter base URL.
`formatter: null` clears the dedicated config; with no dedicated formatter, the
cleaned text is read instead. This matches `g2-octigram`'s Spoken version
settings.

**Verification.** Unit and app tests cover the dedicated-only formatter,
clearing it, sealed key migration, model listing, and streaming formatting;
OpenAPI is regenerated.

## Voice instructions and voice metadata (2026-12-20)

**What changed.** The Voice output panel is capability-gated per engine. The
hub exposes `speech.capabilities` (`voiceInstruct`, `voiceGender`, `streaming`)
and persists `speech.instruct`. Qwen engines advertise voice instructions and
gender metadata: the panel shows a `Voice instruction` textarea and, after
`Load voices`, selectable voice pills with `Female`/`Male` labels. Kokoro adds
Chinese/Japanese voice select menus and shows no instruction field or gender
labels. All model fields in the Assistant settings panels and the Even G2
reply panel are native select menus populated from their endpoint, with the
saved model retained if the list is empty or stale; no model field uses a
datalist combo box. The Qwen sidecar's `/v1/audio/voices` carries each
preset's gender; the hub only forwards it when the capability is present and
sends `instruct` on Qwen speech requests. Audio and tab caches include the
instruction in their key. `Preview voice` saves the panel (including a
just-edited instruction) before synthesis, and plays the editable, device-local
preview text (default: "The release passed 12 checks. 请运行 npm install 命令，
然后重启 API 服务，可以吗？") that exercises Chinese-script preservation, a
number, an embedded English command, and a question in one short take. Both the
instruction and preview text have quiet `Reset` actions; loading voices and
rewrite models moved from the footer to inline field actions, and the footer
keeps only status and Save. Preparation is covered by the 350ms-delayed loading
pulse unless the device-local pulse switch is off.

**Design rationale.** Instructions are style guidance, not a required field, so
the panel keeps them secondary and blank means the server's per-preset default.
Gender is engine-provided metadata, never inferred from a voice id; hiding both
controls for engines without the capability keeps Kokoro's established panel
unchanged. Voice pills reuse the existing small-control grammar and accent
inset active state so the 9 Qwen presets remain scannable without turning every
label into a card.

The Voice field is now a native select menu (not a datalist combo box),
auto-loaded from the configured engine. Capability-gated Kokoro language
mapping adds `Chinese voice` and `Japanese voice` select menus whose automatic
options name the resolved voice (`Automatic — zf_xiaoxiao`, `Automatic —
jf_alpha`); explicit choices persist in `speech.languageVoices` and invalidate
audio caches. Qwen keeps its instruction textarea and gender pills, while
Kokoro hides both.

**Measured.** Reviewed live at 1440, 1024, 390, and 320px in dark and light:
8 captures clean with no horizontal overflow, page errors, or console errors.
The Voice preview group spans both grid columns; instruction and preview text
field headers carry quiet text Resets; `Load voices` and `Load models` sit
inline with their fields; the preview action aligns right above the remaining
connection fields; and the footer keeps only status and Save. The shortened
Read-aloud playback copy removes repeated explanations without changing its
controls or targets. No type, spacing, radius, or colour token was added.

**Verification.** Unit tests cover capability resolution, gender stripping for
Kokoro, Qwen gender preservation, instruction forwarding to synthesis and
streaming, and cache-key separation; OpenAPI is regenerated. The voice-output
e2e suite covers custom preview text, edited-instruction preview, both Resets,
loading pulse, and capability gating.

## Handoff auto-approval feedback (2026-12-22)

**What changed.** The thread opt-in now reports its effective state instead of
persisting an inert checkmark:

- The per-thread control lives only on the sent root row, labelled `Auto-send
  replies in this thread`; the pending proposal card no longer carries it. The
  checkbox is disabled unless the global automatic-reply policy is `On`. Its
  note reads `The global limits still apply.` when on, explains `Automatic
  replies are off` or `paused`, and an already-opted thread says it is opted in
  while automatic replies are off or paused. An unavailable settings read shows
  `Automatic reply settings are unavailable.`; loading shows `Checking automatic
  reply settings…`.
- When the global policy is Off or Paused, the control pairs with one quiet
  `Open automatic reply settings` text action that opens Settings → Automation
  where the Handoffs panel lives. The action is a 44px target on mobile; the
  disabled checkbox keeps the native control at 18px with reduced opacity.
- The sent root row now shows the latest reply's automatic state in its 11px
  reply indicator: `Replied automatically` when the reply was auto-sent, and a
  second 11px muted reason line under `Reply waiting in <target>` when an auto
  attempt was blocked (`Automatic replies are off.`, paused, thread not opted
  in, cooldown, limits, budget, expiry, or unsupported synthetic delivery). The
  fields ride on the read model (`replyAutoApprovalReason`, `replyAutoApprovedAt`)
  so they update from the same `handoff.updated` event as the rest of the row.
- The Settings → Automation → Handoffs note now states that each thread must
  also be opted in from its handoff row. The static handoff prototype uses the
  new `Auto-send replies` wording and the same settings note.

No type, spacing, radius, or colour token was added. The new lines reuse the
existing 11px muted metadata role, `text-button`, surface border, and focus
grammar.

**Measured.** `pnpm ui:review` against a fixture hub at 1440, 1024, 390, and
320px in dark and light covered three matrices (chat with global replies off,
Settings → Automation, chat after an automatic reply): 24 captures clean with
no horizontal overflow or page errors. Probes confirmed at every width: the
opted-in running-off checkbox is checked and disabled, the row reads `Reply
waiting in …` plus `Automatic replies are off.`, the action label is `Open
automatic reply settings`, the enabled state is editable and checked, and the
sent row reads `Replied automatically`. The Settings capture's probe read the
new per-thread opt-in note. The fixture logged one unrelated reply-model probe
400 on the Settings page because its config has no reply endpoint; the chat
captures had clean consoles.

**Verification.** Hub service tests cover the propagated pending reason and its
clearing after manual approval, and the propagated auto-sent timestamp. Chat
e2e covers the inert opt-in explanation with the settings action and a reply
auto-sent after the checkbox is enabled and ticked; the existing handoff,
thread, and settings flows remain covered. OpenAPI reports the contract current.

## Relay approvals on the glass (2026-12-23)

**Files.** `apps/even-realities-g2/src/relay-model.ts`,
`apps/even-realities-g2/src/relay-model.test.ts`,
`apps/even-realities-g2/src/main.ts`, `packages/contracts/src/snapshot.ts`,
`packages/hub/src/http/routes/snapshot.ts`, `packages/hub/src/app.ts`,
`packages/hub/src/auth/profiles.ts`, `packages/hub/src/app.test.ts`,
`tests/e2e/g2.e2e.ts`, `docs/glass-ux.md`, `apps/even-realities-g2/README.md`.

**What changed.** Pending cross-session relay proposals now reach the Even G2
glass app and can be approved or cancelled there. The G2 profile gains the
`handoffs` scope and the boot snapshot includes an optional pending `handoffs`
page beside attention and automation approvals, so the flow adds no extra boot
request. `snapshotAttention` merges attention, approvals, and pending relays;
`handoff.created` and `handoff.updated` refresh the Inbox while it or Home is
open.

A pending handoff maps to a blocking `approval` attention item with id
`relay:<handoff-id>`, title `Relay to <target>`, the plain-text message as its
summary, and a payload marker that keeps API dispatch separate from automation
approvals. It reuses the existing `▲` approval glyph and detail screen. The
action list is `Send relay` (primary), `Read relay…` only when the two-line
summary overflows or Why/Evidence exists, `Cancel` (danger), and the standard
`Open chat`. `Read relay…` opens the shared seven-line reader with the header
`RELAY · <target>` and From/To, the full message, Why, and Evidence in the body;
Back returns to the relay detail. `Send relay` calls
`POST /api/v1/handoffs/:id/approve` and requires a `sent` row, `Cancel` calls the
cancel route, and a non-sent or failed send lands on the standard failure screen
with Retry and Back. `Open chat` opens the source session and never routes a
relay row to the question answer screen. The phone preview mirrors the flow; the
glass never edits relay text.

No new type role, spacing step, radius, control, glyph, route, or navigation
model was added. The relay row reuses the approval glyph, the attention action
list, the existing reader, and the danger/default/primary action styles.

**Measured.** The shared phone bridge page was reviewed at 1440, 1024, 390, and
320px in dark and light with the new flow: 8 captures clean with no horizontal
overflow or page errors, and preview list/body/reader frames stay inside
576×288. At 360px and below the composer head stacks and the target select
caps at the column width, removing the old 19px overflow in
`#phone-session-select`. Existing glass layout tests still pin the 576×288
bounds and fixed footer.

**Verification.** Five relay-model unit tests cover mapping, reader-row gating,
dispatch distinction from automation approvals, action mapping, and reader
text. Hub app tests cover the G2-scoped snapshot handoff page, the handoffs
list route, and approving a relay with a G2 session token. The G2 e2e suite
adds a real-hub flow: create a pending relay, open it from Inbox, scroll the
full reader to the evidence/end marker, return, `Send relay` posts approve and
removes the row, then a second relay is cancelled. The full unit suite passes
at 1,637 tests and the G2 e2e file at 33 tests; OpenAPI regenerated with the
snapshot field.

## Read-only relay capture and write boundary (2026-12-23)

**Files.** `packages/hub/src/services/session-service.ts`,
`packages/hub/src/services/handoff-service.ts`,
`packages/hub/src/services/session-actions.ts`,
`packages/hub/src/services/attention-service.ts`,
`packages/hub/src/http/routes/handoffs.ts`,
`packages/contracts/src/handoffs.ts`, `packages/contracts/src/snapshot.ts`,
`packages/storage/src/state.ts`, `packages/client/src/hub-client.ts`,
`apps/web/src/app/App.tsx`, `apps/even-realities-g2/src/main.ts`, and their
unit/e2e tests.

**What changed.** A read-only foreign-origin source, such as a Hermes session
owned by Telegram, can now originate a one-way relay without the hub writing
back into it, and read-only is enforced at the provider-write boundary rather
than only in the web composer.

- `SessionService.refresh()` diffs provider rows before replacing its cache and
  publishes a debounced `session.updated` with `eventType: "session.sync"` for
  changed rows (the first sync is silent, and unchanged rows emit nothing).
  This is the change signal for providers whose turns have no hub stream and
  also keeps open web/G2 transcripts fresh.
- `HandoffService` reconciles a session's recent transcript on `session.sync`,
  on provider completion updates, and through `POST /api/v1/handoffs/scan`
  (optional `sourceRef`, under the existing `handoffs` scope). The scan reads
  the newest ten messages, sorts them chronologically, ignores streaming or
  incomplete assistant rows (`completedAt` required), skips assistant turns
  before the newest user turn, and cancels pending proposals older than that
  user turn. No scan runs inside GET snapshot or handoff listing. Web calls the
  scan once when a read-only session opens (quiet on failure) and offers
  `Scan for relay` in the read-only bar to retry; G2 `Refresh data` calls the
  scan before refreshing Inbox. A per-session in-flight map collapses
  concurrent scans.
- Captured proposal fingerprints (SHA-256 of normalized assistant text)
  persist in bounded `HubState.handoffScans` (2,000 entries), so a cancelled
  card or a restart does not recreate the same proposal even when Hermes
  changes between live and stored message IDs.
- Provider writes to a read-only session are rejected with a 409 read-only
  conflict through `SessionService.ensureWritable()` across send, queue, retry,
  edit, interrupt, compact, options, branches, fork, undo/redo/restore, move,
  rename, delete, inbox updates, synthetic notices, and provider attention
  actions; `SessionActions` checks before its form-answer bypass, `/relay`
  rejects a read-only target, and hub-owned read markers, archives, drafts, and
  local data stay writable.
- A read-only source is allowed for a root relay: approval writes only to the
  writable target and `propose()` defaults `expectsReply: false` for a
  read-only source (`reply()` now carries `ReplyHandoffInput.expectsReply`). A
  read-only target is rejected at proposal and capture with a visible
  `handoff.capture_failed` reason; a reply block toward a read-only source
  produces the same visible failure instead of a dead sendable card. Synthetic
  receipts are skipped for a read-only source and the receipt endpoint rejects
  them; `tryAutoApprove` blocks with `The source session is read-only; replies
  cannot be delivered there.`

**Design rationale.** There is no new polling timer: the existing session sync
diff is the event source, and the manual route is POST-only so provider reads
never enter snapshot or handoff GET latency. The fingerprint table is bounded
and keyed by content, so message-ID churn across Hermes live/stored projections
and cancelled-card resurfacing cannot duplicate proposals, while first sync and
older sessions do not backfill historical turns. The write boundary preserves
the contract that another surface owns a foreign-origin session without making
hub-owned bookkeeping read-only.

**Measured.** Existing `ui:review` matrices and G2 e2e remain clean. The web
read-only bar gains one inline quiet text action; no new token, radius,
spacing step, type role, or glass glyph was added.

**Verification.** Unit tests cover transcript scanning from a read-only source,
one-way send with no synthetic receipt, fingerprint dedupe across changed
message IDs and cancellation, incomplete-row and stale-pending handling,
read-only target rejection, reply capture into a read-only source, provider sync
events, and the read-only write guard. Hub app tests cover the scan route under
the G2 scope; the G2 e2e still passes all 33 tests, and the full unit suite
passes at 1,644 tests. OpenAPI regenerated for the scan input and snapshot
fields.

## Relay inbox parity and cancellation persistence (2026-12-23)

**Files.** `apps/web/src/app/InboxView.tsx`, `apps/web/src/app/App.tsx`,
`apps/web/src/app/SessionsView.tsx`, `apps/web/src/app/attention-preview.ts`,
`apps/web/src/app/overview-needs.tsx`,
`apps/even-realities-g2/src/main.ts`, `apps/even-realities-g2/index.html`,
`packages/hub/src/services/handoff-service.ts`, and their unit/e2e tests and
docs.

**What changed.** Pending relay proposals now use the existing blocking
approval grammar on the main web Inbox and the Even G2 phone companion, so the
same proposal is visible and actionable wherever the owner looks. Web maps a
pending `Handoff` through `relayAttention` to a `Relay` card with `Send relay`
and `Cancel`, detail text for From/Why/Evidence, event-driven refresh, and
counts in Overview needs and the Sessions rail previews. The phone companion's
**Needs you** list now includes pending relays beside answerable forms; tapping
a relay opens a panel matching the form panel with From/To, the full plain-text
message, Why, Evidence, `Send relay`, `Cancel relay`, and `Close`. Send and
Cancel route through the adjacent hub endpoints and refresh the snapshot;
Close is phone-local and keeps the relay pending. A single active panel hides
the list exactly like a single active form, while the count covers both kinds.

Reply capture now writes the persisted reply fingerprint on capture, treats a
cancelled reply with the same text as an owner decision instead of re-capturing
the old transcript block, and stores that fingerprint when reconciling a legacy
cancelled reply. This closes the loop where cancelling an old in-band reply
could recreate the same card on a later scan or after a restart.

**Design rationale.** The Inbox remains one list with one blocking priority;
relays do not create a second inbox or a second action vocabulary. On the
phone, the relay review panel reuses the existing form panel surface, spacing,
44px targets, and primary/secondary controls. The distinction between Close
(local panel dismissal) and Cancel relay (owner decision on the proposal) is
explicit so a glance at the panel cannot cancel work accidentally. Long relay
messages use `overflow-wrap: anywhere` and the panel inherits the phone
surface's wrap rules, avoiding a new token or layout mode.

**Measured.** With a pending relay fixture on the live hub, `ui:review`
captured Overview, Inbox, Sessions with the new-session panel, Search,
Providers, Settings, and Settings Automation at 1440, 1024, 390, and 320px in
dark and light: 56 captures clean with no horizontal overflow or page errors.
The probe found the Relay card present in Inbox at every width and counted it
in Overview needs. The phone bridge relay flow was exercised at 320px width
with zero document overflow while the panel was open.

**Verification.** Unit tests add the reply-recapture regression, web relay card
mapping/preview/count coverage, and overview needs grouping. The web chat e2e
adds a real-hub flow that lists a pending relay in Inbox, cancels one proposal,
then sends another; the G2 e2e adds a phone **Needs you** flow that reviews,
closes, cancels, and sends pending relays at 320px. The full unit suite passes
at 1,648 tests, the full e2e matrix passes at 199 tests, and the G2 e2e file
passes all 34 tests. Typecheck, OpenAPI, design, brand, and privacy checks are
clean.

## Step panel scroll containment (2026-12-25)

**Files.** `apps/web/src/app/TranscriptViews.tsx`, `apps/web/src/styles.css`,
`tests/e2e/chat.e2e.ts`.

**Symptom.** Opening a reasoning or tool step in the mobile chat left the
transcript panel shifted upward inside its frame, exposing a blank gap above
the composer and clipping the top of the row.

**Cause.** The step reveal used `scrollIntoView({ block: "center" })`.
`scrollIntoView` scrolls every ancestor with scrollable overflow, including an
`overflow: hidden` frame that is still programmatically scrollable. The
transcript frame held its scrollable timeline, so the reveal moved the whole
panel inside the frame instead of only scrolling the panel.

**Fix.** The step reveal now computes a clamped scroll on the transcript panel
itself and never calls `scrollIntoView`. The transcript frame uses
`overflow: clip`, which clips without becoming a scroll container, so focus
and reveal scrolling cannot move the frame. The virtualizer range, spacers,
and measured row heights are unchanged.

**Measured.** With a synthetic 30-row transcript at 390×844, opening a
reasoning tile left the frame `scrollTop` at `0` and the panel aligned inside
the frame; before the fix the frame scrolled `118px` and the panel moved up by
the same amount. The new regression e2e asserts the frame scroll offset, panel
alignment, and that the step stays inside the panel bounds.

## Retry review before turn retry (2026-12-25)

**Files.** `apps/web/src/app/RetryReview.tsx`,
`apps/web/src/app/RetryReview.test.ts`, `apps/web/src/app/TranscriptViews.tsx`,
`apps/web/src/app/TranscriptTimeline.tsx`, `apps/web/src/app/App.tsx`,
`apps/web/src/app/InboxView.tsx`, `apps/web/src/styles.css`,
`apps/even-realities-g2/src/main.ts`, `packages/contracts/src/messages.ts`,
`packages/contracts/src/openapi.ts`, `packages/providers/src/types.ts`,
`packages/providers/src/opencode/adapter.ts`,
`packages/providers/src/openwebui/adapter.ts`,
`packages/providers/src/conformance.ts`,
`packages/hub/src/services/session-service.ts`,
`packages/hub/src/http/routes/sessions.ts`, `packages/client/src/hub-client.ts`,
`packages/testing/src/fake-providers.ts`, `docs/openapi.yaml`, the recovery,
IA, interaction, and design-lock docs, the prototype, and the chat/G2 e2e
tests.

**Problem.** Some providers expose `retry`; clicking Retry immediately ran the
provider write. On OpenCode that staged and committed a revert, erased the
failed turn from the transcript, and resent the prompt before the owner could
see what would happen. The button also always used the current model, offered
no model choice for quota failures, and discovered changed-file/attachment
preconditions only after the click. Completed replies showed a one-click
`Retry`, error cards and inline error attention cards each fired separately,
and G2 retried directly from `Turn failed`.

**Flow.** Every web retry entry opens one inline review panel in place; the
review never starts work until confirmed:

- Assistant error card and inline error attention card use `Retry turn`; a
  completed assistant reply uses `Regenerate`.
- The preview is read-only via `GET /api/v1/sessions/{ref}/retry/preview`.
  Providers report whether history is preserved and any blocking reason/files;
  the hub fills the model when implicit. OpenCode reads the turn diff before
  confirming; Open WebUI reports the preserving sibling flow.
- The panel shows the preceding prompt clamped to two lines with
  `Show full prompt`, attachment names, `On <model>` with the model picker
  when options exist, `Failed on <old>` when different, and the history effect.
  Open WebUI says the current answer stays in the branch history; OpenCode
  uses the danger tone and says the message and error are removed and resent.
  A partial-output failure on a rewriting provider says partial output is
  removed and makes Continue primary with `Continue keeps the partial work.`
- Blocked retries show the provider message and file list, disable the
  confirm, and offer `Edit & fork` where available.
- `Cancel` is focused first; Escape closes and restores focus to the trigger.
  While in flight the buttons disable and the confirm reads `Retrying…`; the
  error card stays mounted and failures render inline without removing the
  failed turn. Model selection saves through the normal session-selection
  path and disables the confirm until it finishes.
- G2 `Turn failed` now lists `Retry…` / `Back`; `Retry…` opens `RETRY TURN`
  with `On <model>` and `Removes failed turn` or `Keeps old answer`, listing
  `Cancel` first then `Retry`. Blocked or unreadable previews offer `Cancel`
  only.

No new type role, spacing step, radius, color token, or navigation route was
added. The review reuses the existing card/control grammar and the prototype
mirrors the inline error review.

**Verification.** Unit tests cover OpenCode/Open WebUI preview contracts, the
hub preview route and client request, and the review prompt/partial-output
helpers. The web e2e adds three cases: failed-turn review with model change,
Escape focus restore and confirmed retry; blocked changed-file Regenerate with
Edit & fork; and Open WebUI branch-preserving retry that keeps the old answer
reachable. The first case also measures the open panel in dark and light at
1440, 1024, 390, and 320px: no document or panel overflow, the panel stays in
the viewport, and action buttons are at least 44px on mobile. G2 e2e covers
the cancel path and a confirmed retry that only posts after confirmation. The
full unit suite passes at 1,666 tests, the e2e matrix passes at 204 tests, and
the G2 e2e file passes all 35 tests. Typecheck, OpenAPI, design, brand, and
privacy checks are clean. A live `ui:review` pass on the root route covered
dark and light at the same four widths with no overflow or page errors.

## Attachment progress, previews, and bounded images (2026-12-27)

**Problem.** Staged attachments showed only a text chip after the hub finished
receiving them. A slow 20 MB upload had no percentage, bytes, cancel, or retry;
failed uploads disappeared into a single overwritten alert and could consume
the five-file quota for the rest of the batch. Images had no thumbnail in the
composer, optimistic sends dropped their preview until the provider echo, and
sent image attachments could render up to 420px tall on a phone. The mobile
remove target also stretched a text-only chip into a tall empty row.

**Fix.** Each staged attachment is now a compact row with a 40px preview,
name, size or bounded text snippet, status, and remove/cancel. Images use a
local object URL immediately; text-like files read a bounded 4 KB preview;
PDF and other files show a type glyph. Uploads run in selection order through
XHR upload progress, so the row shows waiting, percentage plus sent/total
bytes with a 3px progress bar, or a failed reason with Retry. Removing a queued
or active upload aborts it; removing a completed upload deletes the staged
hub file. Preflight validates type, size, and the five-file limit before
staging; failed transfers stay visible per file with Retry/Remove, and a
failure in one file no longer blocks the later files from the same selection.
The optimistic send keeps the local blob preview part until the
provider echo replaces it; tracked object URLs are revoked when no staged row
or optimistic message references them.

Transcript image attachments are bounded to at most 320px wide and 220px tall
on desktop and 180px tall on mobile, with a reserved loading skeleton and the
existing click-to-open full-screen viewer. No type, spacing, radius, or color
token was added. Staged rows reuse the existing surface, border, accent,
danger, radius-sm, and 11/12px tokens; the mobile remove/retry targets remain
44px.

**Files.** `apps/web/src/app/attachment-draft.ts` and its tests,
`apps/web/src/app/App.tsx`, `apps/web/src/app/TranscriptViews.tsx`,
`apps/web/src/app/optimistic.ts` and its tests, `apps/web/src/app/urls.ts` and
its tests, `apps/web/src/styles.css`, `packages/client/src/hub-client.ts` and
its tests, `tests/e2e/chat.e2e.ts`, `docs/ui-ia.md`, and this document.

**Verification.** Unit tests cover Android MIME inference, type/size
validation, text snippets, XHR progress callbacks, blob preview URL resolution,
and optimistic preview parts. The chat e2e uploads a 240×600 PNG at 390×844:
it verifies the uploaded tile appears during a held request with a 40px image
preview and progressbar, releases the request, measures the 40px preview and
44px mobile remove target with no horizontal overflow, sends the image, and
measures the transcript image capped at 180px tall. A second e2e case aborts
the first upload, confirms the failed row and inline error stay in place, and
retries to completion. Typecheck, web build, and targeted tests pass; the full
unit suite passes at 1,734 tests, and `ui:review` captured Overview, Inbox,
Sessions, Search, Providers, and Settings at 1440, 1024, 390, and 320px in
both themes with 48 clean captures and no horizontal overflow or page errors.

## Provider-native questions only (2026-12-28)

**Problem.** The hub inferred pending questions from the latest assistant
message's prose and exposed them through `/api/v1/questions` and
`/api/v1/sessions/:ref/question`. The web client rendered that synthetic
question as a blocking inline card. A prose follow-up such as a trailing
“Also: did you hear…” could be misread as a question with choices borrowed from
an unrelated earlier list, and submitting an answer sent the invented label as
a normal user message because no provider question existed.

**Fix.** The prose question parser and its tests were removed. A pending
question now exists only when the provider exposes a structured question: a
running `question` tool call in the transcript, or a provider-native question
form in attention. `QuestionService` checks provider-native attention forms
first (fields, options, and `attentionID` become the prompt) and otherwise
reads a running `question` tool call; assistant text is never parsed. The form
mapping lives in `native-question.ts` and preserves field labels, option
descriptions, boolean Yes/No choices, free text, destructive confirmation, and
the stable attention id/revision used for answer validation. Reply
suggestions receive the same provider-native `QuestionService` prompt through
an optional lookup, so G2 answer suggestions keep working for native forms and
tool questions. The `/question` route is a thin delegate to the service.

**G2 flow review.** Native `question` tools and provider attention forms both
continue to appear through `/api/v1/questions` and `/api/v1/sessions/:ref/question`
with an `attentionID` for forms; the G2 answer path maps answers back through
`formFieldsForSend` and the provider form reply. G2 unit and e2e coverage was
updated so sessions with only assistant prose no longer show `? Answer`, while
sessions with a mocked or real provider-native question keep the answer screen,
failure row, retry flow, phone form, batch answers, and glass marker. No
question-parser or prose fixtures remain.

**Files.** `packages/hub/src/services/native-question.ts` and its tests,
`packages/hub/src/services/question-service.ts` and its tests,
`packages/hub/src/services/reply-service.ts`,
`packages/hub/src/services/question-parser.ts` and its tests (removed),
`packages/hub/src/http/routes/questions.ts`, `packages/hub/src/app.ts`,
`packages/hub/src/main.ts`, `packages/hub/src/app.test.ts`,
`tests/e2e/g2.e2e.ts`, `docs/design.md`, `docs/ui-ia.md`,
`docs/glass-ux.md`, `docs/g2-question-flow.md`,
`docs/code-structure.md`, and this document.

**Verification.** The full unit suite passes (1,726 tests), including native
question mapping, prose rejection, form answer validation, stale-resolve
conflicts, batch answers, free-form form replies, and native reply-suggestion
lookup. G2 e2e passes all 40 tests including phone question/answer,
failure/retry flow, action-row stripping, voice/reply, and provider-native
question markers. The web question e2e cases (pending question form, answered
question cards, question draft restore) pass, and typecheck passes.

## Running activity durations (2026-12-28)

**Problem.** A running shell or tool tile computed its duration fallback once
when its message parts were first derived. `stepsFromParts` caches by the
parts object and `ActivityTiles` had no clock, so the displayed metric stayed
frozen until a provider update or a page refresh recomputed it. Background
`shell` rows had the same issue because `Date.now()` ran only during render.

**Fix.** Duration-fallback metrics carry `liveMetric`, and
`liveActivityStep(now)` recomputes only that fallback from the provider's
`startedAt` without invalidating cached counts, exits, diffs, or completed
durations. The shared `useNow` hook ticks once a second while a visible
activity row has a live metric; hidden tabs skip ticks and catch up when they
become visible again. Running background shell rows use the same clock. No
visual token, layout, or copy changed.

**Files.** `apps/web/src/app/activity.ts`,
`apps/web/src/app/activity.test.ts`, `apps/web/src/app/use-now.ts`,
`apps/web/src/app/TranscriptViews.tsx`, `docs/ui-ia.md`, and this document.

**Verification.** Unit coverage asserts a running shell duration recomputes
from the supplied clock, count metrics stay static, completed durations stop
ticking, and background rows import the shared clock. Typecheck and the web
test suite pass.

## Queue return to composer (2027-01-02)

**Problem.** Expanding the composer queue and pressing the cross deleted the
queued message from the provider inbox without preserving its text; if the
composer already had a draft, bringing a queued message back would also risk
discarding that draft and breaking browser undo.

**Fix.** The row action is now `Return queued message to composer` (tooltip
`Return to composer`, same cross glyph). It deletes the provider inbox item,
then replaces the composer textarea content with the queued text through one
native `insertText` edit, preserving the browser/system undo stack. A browser
undo restores the previous composer content as one step; the restored text
also saves through the existing draft path. If the delete fails, the queue row
remains and the draft is untouched. No layout, token, icon, or spacing change
was added; the existing queue drilldown and cross target remain.

**Files.** `apps/web/src/app/App.tsx`, `tests/e2e/chat.e2e.ts`,
`docs/ui-ia.md`, `docs/interaction-contract.md`, and this document.

**Verification.** The chat e2e queues a follow-up, fills the composer with an
existing draft, presses the cross, asserts the queued text replaces the draft
and leaves the queue, then sends `Ctrl+Z` and asserts the previous draft comes
back with no transcript user row for the queued message.

## Pending steer status (2027-01-02)

**Problem.** A steer POST is accepted as soon as OpenCode enqueues it in the
provider inbox, but it does not run until the current step ends. The optimistic
transcript row switched straight to a normal sent appearance, and the pending
inbox row was also marked sent, so a busy OpenCode could look as if the steer
had already been executed. Reloading dropped the optimistic row and exposed the
same undifferentiated inbox row.

**Fix.** Add an explicit `steering` optimistic state (`Steer pending. Waits for
the current step to finish.`). After a steer is admitted by a provider with
inbox-backed pending steers, the optimistic row keeps that status until the
provider transcript echoes the message and reconciliation removes the
optimistic copy; the injected pending-steer rows from the provider inbox use
the same status on reload and other clients. The requested delivery is carried
through offline-queue replay and retry so restored/retried steers keep the
pending status, and inbox polling continues while pending steered rows exist
even when the cached session status is not running. Queued Send now promotion
lands on the same pending row. No new panel, layout token, colour, or spacing
step was added; the status line uses the existing muted message-send-state
grammar and polite status role.

**Files.** `apps/web/src/app/optimistic.ts`,
`apps/web/src/app/optimistic.test.ts`,
`apps/web/src/app/message-order.ts`,
`apps/web/src/app/message-order.test.ts`,
`apps/web/src/app/send-queue.ts`, `apps/web/src/app/App.tsx`,
`apps/web/src/app/TranscriptViews.tsx`,
`packages/testing/src/fake-providers.ts`, `tests/e2e/chat.e2e.ts`,
`docs/ui-ia.md`, `docs/interaction-contract.md`, and this document.

**Verification.** Unit tests cover accepted steering statuses, optimistic
delivery metadata, pending inbox row status, and queue replay. The chat e2e
blocks a running session with a slow turn, sends a steer, and asserts the
pending status appears immediately, stays out of the queue summary, and remains
after reload from the provider inbox; the queue promotion e2e asserts Send now
shows the same pending status.

## Pending steered prompts (2026-12-28)

**Problem.** A steered prompt sent during a long-running tool step was accepted
by the provider but held in its inbox until the step finished. The optimistic
row disappeared on reload or another client, and the inbox's pending steer item
was ignored because only queued items rendered in the composer summary, so the
message looked lost for the rest of the step.

**Fix.** Pending `user` inbox items with `delivery: "steer"` now render as
transcript user rows keyed by the provider message id, sorted at their send
time. A matching local optimistic row suppresses the inbox copy, a delivered
message with the same id replaces the pending row, and stale duplicate rows are
skipped. The transcript uses the existing user-message grammar and no new
layout, color, type, spacing, or copy token was added.

**Files.** `apps/web/src/app/message-order.ts`,
`apps/web/src/app/message-order.test.ts`,
`apps/web/src/app/TranscriptViews.tsx`,
`apps/web/src/app/transcript-views.test.ts`,
`apps/web/src/app/App.tsx`, `docs/ui-ia.md`,
`docs/interaction-contract.md`, and this document.

**Verification.** Unit coverage covers pending steer filtering, delivery-id
deduplication, optimistic-row suppression, reload visibility, and time-ordered
merging. Typecheck and the web test suite pass.

## Multi-select question form readability (2026-12-28)

**Problem.** A provider `multiselect` question rendered through the bare
checkbox branch instead of the choice-row grammar used by `select` fields:
the long question description sat below all options in 11px faint helper text,
option descriptions were dropped, the field did not span the card width, and
`custom: true` had no free-text row. A form whose question explains the state
and asks what to do next was effectively unreadable in chat.

**Fix.** `select` and `multiselect` now share one choice-field renderer. The
field title is the 10px uppercase label, the provider description is the full
14px/500 question above the choices, and the hint switches between
`Select one answer` and `Select one or more answers`. Option rows show radio
or checkbox controls, the label, the provider description at 12px/1.5, and the
numbered index; selected rows use the existing accent border and inset. The
`Type your own answer…` row renders a checkbox for multiselect and keeps the
typed value alongside selected option values. Question, textarea, and number
fields also place their description above the control in the same 14px/500
style. No new type, spacing, radius, or color token was added, and native
controls keep their accessible names and 16px mobile input text.

Synthetic tool-question prompts preserve `multiSelect` as a multiselect field,
and their answer builder accepts an array of selected values.

**Files.** `apps/web/src/app/InboxView.tsx`, `apps/web/src/styles.css`,
`apps/web/src/app/question-prompt.ts` and its tests,
`tests/e2e/chat.e2e.ts`, `docs/ui-ia.md`, and this document.

**Verification.** Unit tests cover multiselect prompt projection and joined
multi-selection answers. The chat e2e test renders a provider-native
multiselect question at 390×844 and asserts the full question text is visible
(not clamped) above the choices, all option descriptions and the multi-select
hint render, option and custom checkboxes are present, and submitting sends
the selected option values plus custom text in one field array. Typecheck and
the full unit suite passes at 1,742 tests.

## Modal surfaces and Back (2026-12-29)

**Problem.** Several modal-like surfaces did not respond to the browser or
Android Back action as a dismissal. The model/agent sheet and the pairing QR
scanner were hand-rolled overlays; their scrims intercepted pointers but Back
still navigated the page behind them. Native `<dialog>` viewers handled the
platform close request, but browsers that report Back as history navigation
still moved the route instead of closing the top dialog. A few native dialogs
also captured their opener after `showModal()` had already moved focus, so
closing them did not reliably return focus to the control that opened them.

**Fix.** Every modal surface now uses a native `<dialog>` opened with
`showModal()`: the model/agent bottom sheet, QR scanner, Inspector overlay, and
the existing viewer/reader/preview/live-work/move/archive/new-session/provider/
assistant dialogs. `ComposerContextSheet` and `SessionInspector` replace the
hand-rolled scrims with native backdrops; the Inspector stays a plain open
column at 1320px and above and becomes a modal drawer or bottom sheet below it.

Local dialogs that are not already URL- or history-state-addressed register a
same-URL history sentinel through `useDialogBack`. Back pops the sentinel and
closes the topmost dialog without leaving the screen; nested layers unwind one
per Back, and closing with a button, Escape, backdrop, or native cancel removes
the sentinel so the next Back leaves the screen normally. The history provider
ignores modal-only popstate entries, keeping the route key and scroll intact.
Route-backed overlays keep their existing history entries: Inspector, `?preview=`,
new session, provider editor, and assistant.

Focus is captured before `showModal()` and restored after the dialog closes.
Escape guards now ignore underlying inline surfaces when a modal dialog is open,
so closing a viewer or reader does not also collapse an activity step panel,
dock, or the mobile context sheet. No type, spacing, radius, or color token was
added.

**Files.** `apps/web/src/app/dialog-history.ts` (new),
`apps/web/src/app/ComposerContextSheet.tsx` (new), `App.tsx`, `SessionInspector.tsx`,
`LoginView.tsx`, `MediaViewer.tsx`, `PayloadReader.tsx`, `FilePreview.tsx`,
`SessionArtifacts.tsx`, `LiveWorkStatus.tsx`, `WorkspaceRecovery.tsx`,
`SessionsView.tsx`, `AssistantDock.tsx`, `ActivityTiles.tsx`, `focus.ts`,
`history.tsx`, `apps/web/src/styles.css`, `docs/ui-ia.md`, and this document.

**Verification.** The chat e2e adds Back coverage for the model sheet, full
output, subagent stop, viewer, artifact snapshot, overlay Inspector, nested
file preview/viewer, payload reader, move/archive dialogs, provider dialog, and
checks that nested layers close one at a time while focus returns to the opener
and the route stays put. The assistant e2e covers Back closing a preview sheet
without closing the dock and closing the global assistant dialog from the
Overview. The accessibility e2e covers the QR overlay's native modal state,
Back dismissal, camera stop, and focus return. The full e2e suite passes: 151
chat, 11 assistant, 20 accessibility, and 40 G2 tests. Unit tests pass (1,742),
typecheck passes, and `ui:review` captured the changed routes at 1440, 1024,
390, and 320px in dark and light with no horizontal overflow or page errors.
The model/agent sheet and QR scanner were also checked at 390px in the live
app; both use the native backdrop and keep their previous sheet geometry.

## Agent activity image traversal (2026-12-29)

**Problem.** Opening an image inside an expanded agent activity step passed a
single image to the shared viewer, so Left/Right still panned the image instead
of moving through the activity's images. The Artifacts gallery already had
viewer-backed Previous/Next controls, but activity images had no sequence.

**Fix.** The activity adapter now builds an ordered gallery from every tool
output image in the open activity group, using the same flattened step order as
the tile grid. Each image in a step opens the shared viewer with sequence
navigation; Left/Right and the existing edge Previous/Next buttons move across
the group. Neighbor sources are prefetched through the shared image cache and
adapter, and the current image source is reused immediately. The viewer hint
reports `← → switch images`; boundary buttons are omitted at the first and last
image, and a group with one image keeps the original arrow-key panning. Other
viewer callers (Artifacts gallery, message images, diagrams, tables) are
unchanged.

**Files.** `apps/web/src/app/TranscriptViews.tsx`,
`apps/web/src/app/image-loading.ts`, `apps/web/src/app/MediaViewer.tsx`,
`apps/web/src/app/viewer-store.ts`, `tests/e2e/chat.e2e.ts`,
`docs/ui-ia.md`, and this document.

**Verification.** The chat e2e fixture renders two image-reading steps in one
activity group, expands the grid, opens the first image, asserts the hint and
edge buttons, moves to the second image with ArrowRight, returns with
ArrowLeft, and moves forward again with the Next image button. Typecheck, unit
tests (1,742), and the full chat e2e suite (150 tests) pass.

## Short file mention resolution (2026-12-31)

**Problem.** Agents often name a file without its full path (`App.tsx`,
`status.ts`, `src/auth.ts`). The preview treated every mention as a path
relative to the session directory, so a nested file failed with a 404.

**Fix.** The hub now resolves relative mentions before the preview reads them.
Response order is exact relative path (recorded artifact or provider find
match), unique basename/trailing-path match, then sorted candidates. Recorded
`read`/`write`/`edit` artifacts contribute operation context and recency;
OpenCode's `/api/fs/find` supplies files the agent did not touch. Multiple
candidates open one native modal picker inside the file preview sheet: title
`Which file?`, objective match count, basename plus mono directory path, source
label (`Edited in this session`, `Read in this session`, or `Found in
project`), 44px mobile rows, arrow-key/Home/End movement, and a path filter
once more than eight candidates exist. Selection replaces the preview path and
loads the file; truncation says how many sorted matches are shown. Traversal
and absolute mentions return `not_found`. The picker introduces no route, sheet
grammar, type role, spacing step, radius, or colour token; it reuses the file
preview surface and existing 11px mono metadata.

**Files.** `packages/contracts/src/files.ts`, `packages/contracts/src/artifacts.ts`,
`packages/contracts/src/openapi.ts`, `docs/openapi.yaml`,
`packages/providers/src/types.ts`, `packages/providers/src/sdk.ts`,
`packages/providers/src/opencode/adapter.ts`, `packages/testing/src/fake-providers.ts`,
`packages/hub/src/services/session-service.ts`, `packages/hub/src/http/routes/files.ts`,
`packages/client/src/hub-client.ts`, `apps/web/src/app/FileMatchPicker.tsx`,
`apps/web/src/app/FilePreview.tsx`, `apps/web/src/styles.css`,
`packages/hub/src/app.test.ts`, `packages/hub/src/services/session-service.test.ts`,
`packages/contracts/src/artifacts.test.ts`,
`packages/providers/src/opencode/adapter.test.ts`,
`packages/client/src/hub-client.test.ts`, `tests/e2e/chat.e2e.ts`,
`docs/ui-ia.md`, and this document.

**Verification.** Unit tests cover artifact operation/timestamp extraction,
artifact-cache invalidation by tool-bearing transcript reads, OpenCode find
request/normalization/caching/coalescing, lazy transcript fetch when provider
search resolves, exact-root priority, sorted ambiguity and artifact metadata,
filter-before-limit behavior, outside-root artifacts, provider failure
fallback, traversal rejection, truncation, resolution counters, the hub route,
and the client method. The chat e2e injects `plan.md`, `status.ts`,
`common.ts`, and a short inline chart image: the unique mention opens directly,
the inline image resolves to a blob URL, the ambiguous mention opens the picker,
choosing `tests/status.ts` loads its content, ten matches expose the filter, and
typing `m9/` narrows the picker to `m9/common.ts`; at 390px the rows remain at
least 44px and the document has no horizontal overflow. `ui:review` captured
Overview, Inbox, Sessions, New session, Search, Providers, and Settings at 1440,
1024, 390, and 320px in dark and light: 56 captures clean with no overflow or
page errors. `brand:check` passes after `brand:screens` refreshed the changed
stylesheet manifest.

## Open preview links in new tabs (2027-01-01)

**Problem.** File mentions and session-file links were buttons or `#`
anchors that only ran an in-page click handler. Ctrl/Alt-click, middle-click,
and the browser context menu could not follow them into a new tab, even though
the session preview already had a `?preview=<path>` deep link.

**Fix.** File mentions are now real anchors with a dashed code-span treatment
and no underline; previewable Markdown session-file links carry their
`/file?session=<ref>&path=<path>` standalone deep-link href instead of `#`.
Plain clicks keep the in-place preview sheet; modifier-click, middle-click,
and context-menu actions use the browser's native link behavior. The
standalone target is a shell-free resolver page with a filename/path header
and exactly one `h1` when loading, showing the error, or showing the picker;
there is no rail, topbar, transcript, composer, or Inspector. Once the path is
unique or a picker candidate is chosen, it redirects the tab to the freshly
minted `/preview/<ticket>/<file>` URL so the browser displays the raw file
directly. The preview ticket keeps its ten-minute in-memory lifetime; the
stable `/file` URL is the durable entry point. Picker candidates link to
`/file?...path=<candidate>`; plain click selects in the open sheet, while
modifier/context actions open the candidate in a new shell-free tab. A new tab
carrying an unresolved short mention runs the normal resolver and shows the
picker first. No new panel or visual token was added; the existing `?preview=`
route stayed for in-app chat links while `/file` is the standalone resolver
target.

**Files.** `apps/web/src/app/router.ts`, `router.test.ts`,
`apps/web/src/app/route-cache.ts`, `app-helpers.tsx`, `App.tsx`,
`StandaloneFileView.tsx`, `FilePreview.tsx`, `markdown.ts`, `Markdown.tsx`,
`apps/web/src/app/FileMatchPicker.tsx`, `apps/web/src/styles.css`,
`tests/e2e/chat.e2e.ts`, `docs/ui-ia.md`, `docs/design.md`,
`docs/interaction-contract.md`, and this document.

**Verification.** Unit tests cover the `/file` route href/parse/rejection and
existing preview routing. The targeted chat e2e asserts mention, Markdown link,
and picker candidate hrefs point at `/file`, normal clicks still open the
in-place sheet, and navigating an ambiguous mention deep link renders the
shell-free `.file-view` picker at 390px with one `h1`, zero shell elements, and
no horizontal overflow; choosing a candidate (and opening a candidate's direct
`/file` link) redirects the tab to the fresh `/preview/<ticket>/<file>` URL and
serves the file directly. The assistant mention e2e passes. A live video path
was verified to redirect from `/file` to its direct `/preview/<ticket>` media
URL with no app shell. `ui:review` captured the shell-free resolver/picker page
for an ambiguous mention at 1440, 1024, 390, and 320px in dark and light: 8
captures clean with `shell:0`, `h1:1`, `view:1`, no overflow, and no page
errors.

## Session chat dates (2026-12-29)

**Problem.** The transcript auto-scrolls to the latest message, leaving its
single date separator off-screen in longer sessions. Visible messages showed
only `HH:MM`, so a reader could not tell which calendar date a message came
from without scrolling to the top. Date separators were also low-contrast and
relative-only (`Today`/`Yesterday`), hiding the actual date.

**Fix.** Every message role line now renders its local calendar date and time
via the existing `formatDateTime` formatter (`Dec 29, 2026, 2:32 AM`), keeping
the hour/minute precision and `<time>` semantics. Date separators render their
explicit calendar date as well: `Today · Dec 29, 2026`,
`Yesterday · Dec 28, 2026`, or `Nov 18, 2025`, inside a `<time>` element, with
the existing muted metadata color instead of faint. The deep-linked focus bar
uses the same date-and-time label. No type role, spacing, radius, route, or
layout structure changed.

**Files.** `apps/web/src/app/app-helpers.tsx`, `app-helpers.test.ts`,
`apps/web/src/app/TranscriptViews.tsx`, `apps/web/src/app/App.tsx`,
`apps/web/src/styles.css`, `tests/e2e/chat.e2e.ts`, `docs/ui-ia.md`, and this
document.

**Verification.** Unit tests cover the relative-plus-absolute day labels and
year inclusion. The chat e2e injects a fresh message and asserts its role line
shows the full localized date and time while the day separator reads
`Today · <calendar date>`. Typecheck passes, the full unit suite passes at
1,744 tests, and the full chat e2e suite passes at 151 tests.
