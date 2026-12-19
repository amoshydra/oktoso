# Speech and TTS

Status: text preparation, the OpenAI-compatible engine adapter, the hub
routes, Settings → Voice output, the app-level read-aloud player, best-effort
headset auto-speak, and G2 phone playback are shipped. VR playback is next.

## Engine decision

TTS runs through an OpenAI-compatible `/v1/audio/speech` endpoint. The first
engine is **Kokoro-FastAPI**, serving Kokoro-82M.

The hub stays a Node-only proxy:

- It never loads model weights or native runtimes.
- It sends text to the configured endpoint and returns audio.
- Provider keys stay in hub settings; the browser never sees them.
- Audio is not persisted by the hub.

Weights live in an operator-owned model root outside the repository. The
sidecar reads that root; the hub stores only the endpoint, model, voice,
format, speed, timeout, and optional key. A browser-only engine can be added
later, but it does not help the G2 or VR clients, so it is not the default.

Kokoro-82M is the default because it is Apache 2.0, small, CPU-capable, has 54
voices, and has a mature OpenAI-compatible server. Kitten TTS 0.8 Nano/Micro
(Apache 2.0, 15M–40M parameters, ONNX, 25–41 MB) is a possible tiny fallback.
Kitten TTS 2 is much larger and its 1.7B weights use a restrictive community
license, so it is not a default. Qwen3-TTS (Apache 2.0, 0.6B/1.7B, streaming)
is the newer local option if GPU quality or cloning becomes a goal. Chatterbox
is retired.

## Hub path

`SpeechService` calls `POST {baseUrl}/audio/speech` with the OpenAI body
(`model`, `input`, `voice`, `response_format`, `speed`, `stream: false`) and
returns the audio bytes. The prepared text is split at sentence boundaries. The
batch first segment is capped at 350 characters so playback can start quickly;
the streamed formatter caps its first segment at 120 characters at a clause or
space boundary, then targets 400 for later streamed segments so the next chunk
is ready before the current one ends. Batch chunks target 900. Each segment is
one audio
request. The player asks
for chunk 0 first, starts it as soon as it arrives, and prefetches the next
chunk while the current one plays. The prepared id is kept for the whole
segment sequence, so the model is not called again.

`POST /api/v1/speech/prepare` accepts:

```json
{ "text": "The reply text", "summarize": true }
```

- `text` is required and capped at 20,000 characters. The formatter is told
  not to exceed 7,500 characters; that is a ceiling, not a target. The prepared
  spoken text is hard-capped at 8,000, so only an answer past 8,000 is trimmed.
- `summarize` overrides the saved enable switch for one request. When omitted,
  the Settings value decides. The saved `alwaysSummarize` flag chooses whether
  a spoken version is generated for every reply or only when useful.
- It returns JSON with a short-lived `id`, the final `text`, its `segments`,
  character counts, and spoken-version/code/truncation notes. Prepared text is
  held in memory for ten minutes, at most 50 entries, and never written to disk.
  The cache is keyed by the reply text plus the speech and formatter settings,
  so preparing the same reply again returns the same id without another model
  call. Passing `refresh: true` bypasses that prepared-text cache and asks the
  formatter again. `/preview` remains an alias for older clients.
- `POST /api/v1/speech/prepare/stream` accepts the same body and returns
  `text/event-stream`. `segment` frames carry complete spoken sentences as the
  formatter writes them; exactly one `done` frame carries the final preview,
  id, text, segments, and notes; an `error` frame ends a failed stream. The
  first segment is emitted as soon as one complete sentence or clause of at
  least 40 characters is available, without waiting for sentence-ending
  punctuation. It is capped at 120 characters at a clause or space boundary;
  later streamed segments target 400, so the next chunk can be synthesized
  before the current one finishes playing.
  When no spoken version is used, the stream emits `done` only and the client
  uses the prepared id and the existing chunk path. If the formatter fails
  before the first segment, the hub falls back to the stripped reply and marks
  `summaryFailed`; if it fails later, the received segments are kept. Passing
  `refresh: true` bypasses the prepared-text cache and retries the formatter.
- `POST /api/v1/speech` accepts either the original `{ text, summarize }`, or
  `{ "preparedId": "...", "chunk": 0 }`. The id path reuses the prepared text,
  so an Always pass is not generated twice. `chunk` is zero-based; omit it to
  synthesize the whole prepared text in one request. The response reports
  `X-Oktoso-Speech-Chunk` and `X-Oktoso-Speech-Chunks`.
- The audio response is `audio/*` with `Cache-Control: no-store`, the notes in
  `X-Oktoso-Speech-*` headers, and no persisted file or database row. Synthesized
  chunks are also kept in a bounded hub memory cache (64 MB, ten minutes) keyed
  by prepared id and chunk, or by the final text for streamed segments, so G2,
  a reload, or a repeated request does not call the TTS engine again.
- The browser fetches the route with its normal bearer token and creates a
  short-lived `blob:` URL. No hub token is placed in an `<audio src>` or media
  URL. A `blob:` URL is the short-lived ticket.
- In Settings, `Load voices` fills the datalist from the engine and `Preview
  voice` saves the panel first, then plays a short unfiltered sample so the
  voice can be judged without generating a spoken version.
- `GET /api/v1/speech/voices` asks the configured engine for its voice list
  (`GET {baseUrl}/audio/voices`) and returns `{ "data": [{ "id": "...",
  "name": "..." }] }`. Settings uses it to fill the Voice datalist; the field
  stays free text so an engine with no list endpoint still works.
- The prepare, stream, audio, and voice routes require the `speech` scope. Phone and G2
  tokens have it; G2 plays through the phone because the glasses SDK exposes
  only microphone input, not speaker output.

## Text preparation

The shared package is `@amoshydra/oktoso-speech`, in `packages/speech`. It is
pure TypeScript and can run in the hub or a client.

Both batch and streaming use `createSpeechSegmenter` from the same module.
`batch` packs complete sentences; `stream` may emit the first clause early.
They share sentence, clause, chunk-cap, and Markdown-cleaning rules.

`prepareSpeech(text, options)` returns:

- `text`: the final spoken text
- `segments`: sentence-boundary chunks for one or more audio requests; batch
  chunking caps the first at 350, while the hub stream caps its first at 120
  with a clause boundary so playback can start sooner
- `notes`: counts for code blocks, inline code, tables, images, URLs, HTML,
  emoji, spoken-version use/failure, truncation, and stage failures

Behavior:

- Fenced code blocks, pipe tables, HTML tags, link destinations, image
  destinations, emoji, heading markers, list markers, and blockquote markers
  are removed.
- Inline code keeps its content without the backticks. Bare URLs are kept,
  including autolinks. HTML text content and image alt text survive; only the
  tags are removed.
- Link labels and image alt text are kept because they usually carry meaning.
- Inline code is protected while the surrounding Markdown is cleaned, so an
  inline `<div>` is not mistaken for an HTML tag.
- Emphasis markers are removed without damaging identifiers.
- The text is normalized and truncated at a sentence boundary if it exceeds
  `maxChars`.
- `segments` splits at sentence boundaries, then at spaces for an oversized
  sentence.

Defaults: 8,000 spoken characters, 900 characters per segment, and a spoken
version threshold of 2,000 raw characters. The hub tells the formatter not to
exceed 7,500 characters and passes `firstChunkChars: 350` for the batch
chunker and `120` for the streamed first segment. Batch chunks target 900;
streamed later chunks target 400. Both keep the 8,000 hard cap.

## Spoken formatting hook

The module does not call a model. `prepareSpeech` accepts an injected
`SpeechSummarizer`:

```ts
const result = await prepareSpeech(reply, {
  summarize: async (request) => {
    const answer = await assistant.complete(buildSpeechSummaryPrompt(request));
    return answer.text;
  },
});
```

The web player and G2 share `@amoshydra/oktoso-read-aloud`'s headless
controller. It owns stream consumption, per-segment TTS, prefetch, buffering,
the loading cue, stop/retry, and cache hooks; the clients only provide audio and
UI adapters. The hub still owns the formatter and TTS transport.

The hub wires the hook to one shared formatter transport. Batch callers ask
for a JSON completion; the streamed player asks for SSE deltas. Both use the
same prompt, model parameters, output-token limit, timeout, and content
extraction. The formatter uses only the web reply config (`reply`); the Even G2 override
does not apply to web speech. If reply assistance is off, unconfigured, or
returns an error, the spoken version is skipped and the stripped draft is read
instead.

The spoken version is requested when the raw reply reaches the threshold, or
when a short reply is mostly block code or table content. **Always** passes a
threshold of zero, so every non-empty reply gets the same model call. A failed
or empty result falls back to the stripped text instead of failing the turn.

`buildSpeechSummaryPrompt` sends the **full raw reply**, including fenced code
blocks and tables, as context. Its job is formatting, not compression: it must
preserve every factual detail, decision, number, date, name, instruction,
caveat, and next action. It keeps the original order, turns headings, lists,
links, and inline code into speech, and describes a code block or table by its
key inputs, outputs, and values instead of reading punctuation line by line.
It is told not to exceed 7,500 characters, as a ceiling rather than a target,
and is not asked to aim for brevity. The hard cap remains 8,000, so an answer
between 7,500 and 8,000 is kept; only an answer past 8,000 is trimmed. A
live 2,202-character release brief with a code block and table produced a
2,598-character spoken version in 5.5 seconds; names, dates,
numbers, code, table values, caveats, rollback, and next actions survived, with
only date and unit formatting normalized. A live 1,920-character reply split into
four segments (328, 563, 892, 140 characters): prepare took 3.7s, the first
chunk took 2.2s / 0.38MB, and the whole reply took 13.4s / 2.20MB, so first
audio began about 11.2s sooner. On a
1,920-character repeat, prepare dropped from 3.7s to 2ms with the same id, and
a repeated 0.38MB first chunk dropped from 2.2s to 2ms. A live 702-character
reply with streamed formatting produced its first 59-character segment in
0.73s, started audio at 2.04s, and finished formatting at 1.58s; the same text
through the batch path took 1.34s to prepare and 4.11s to first audio. A live
332-character single-sentence reply started audio at 2.14s: the first clause
(52 characters, ending at the colon) was ready in 0.65s and the formatter
finished at 1.03s. The old 350-character first cap took 5.65s to first audio.
A 439-character multi-sentence reply started at 1.84s with a 52-character
first segment.


## Plugin boundaries

- `SpeechTextStage`: a pure text transform between stripping and chunking.
  Use it for pronunciation fixes, house style, or extra removal rules.
- `SpeechSummarizer`: injected LLM call. The caller owns the endpoint, key,
  prompt transport, and timeout.
- `SpeechService`: the OpenAI-compatible engine adapter. It owns the endpoint
  request, content type, timeout, and audio bytes; it does not know which
  sidecar or container serves the endpoint.
- The model root belongs to the engine sidecar, not the hub.

## Read-aloud player

A completed assistant message with text shows one quiet **Listen** action
beside Copy when Voice output is enabled. Pressing it:

1. calls `/api/v1/speech/prepare/stream` and shows the exact spoken text in the
   player as it arrives;
2. starts `/api/v1/speech` for the first streamed segment while the formatter is
   still writing, or uses the prepared id and chunk 0 when no spoken version is
   needed;
3. plays the first segment while later segments are synthesized, then continues
   through the rest, without a second spoken-version call.

There is no separate Preview action. The preview and the audio are one flow.
While the initial audio or the next segment is loading, the player plays a
392Hz pulse once per second at speech-level loudness after a 350ms gap. It stops
as soon as audio starts. Between chunks the bar shows `Part n/N · ···` instead
of an English loading label. The Read-aloud playback panel has a device-local
switch for this pulse, on by default. The preview is collapsed by default. `Show text` expands it, and
that preference is remembered for later playbacks. When the formatter falls back,
the collapsed bar shows a quiet `Retry` action; the expanded preview reads
`Read without reformatting` and offers `Retry formatting`. Retry clears the tab
cache, sends `refresh: true`, and asks the formatter again; a successful retry
replaces the fallback audio with the reformatted version.

The player is a persistent bar under the topbar, not a floating overlay. The
composer owns the bottom edge and Details owns the right edge, so a floating
card would cover one of them at 1024 or 1320. The bar pushes content instead.

- The bar shows the session title, state, elapsed/duration, a 2px progress line,
  Play/Pause/Replay, `Show text`/`Hide text`, and Stop. For chunked audio it
  reads `Part 2/5` and the progress line covers the whole segment sequence. The
  part count grows as formatter segments arrive. The title opens the source
  session.
- The expanded preview is medium length: 10rem desktop and 8rem mobile, then
  scrolls. It shows `Reformatted for speech`, `Read without reformatting`,
  `Block code skipped`, or `Trimmed`.
- Playback is app-level. Switching sessions or views does not stop it; only
  Stop, a new Listen, sign-out, or closing the app does.
- The tab keeps a bounded chunk-blob cache (12 entries, 64 MB) keyed by message,
  text hash, and the voice/format/speed/spoken-version settings. A replay after
  the chunks finish starts immediately without a prepare or audio request,
  segment by segment. Settings changes and sign-out clear it; it does not
  survive a page reload.
- Media Session metadata and play/pause/stop handlers let OS and headset media
  keys control the same audio.
- The bar is 56px desktop and 58px mobile. Icon controls are 44px on mobile.

## Headset auto-speak

The Read-aloud playback panel is device-local. It offers **Auto-speak new
replies when headphones are connected**. When enabled, the newest completed
assistant reply in the visible session auto-plays after the turn finishes.

Detection is best-effort:

- `enumerateDevices()` labels are matched against headphone, headset, earbud,
  AirPods, Buds, and Bluetooth names, and `devicechange` triggers a recheck.
- Browsers hide labels until microphone permission is granted. **Check for
  headphones** asks for that permission, stops the microphone immediately, and
  rechecks. iOS Safari may still not expose output names.
- If the browser cannot list devices, the switch is disabled. The system audio
  route still decides where audio plays; only the automatic trigger is lost.
- Auto-speak requires a visible tab and applies to the open session only.

## G2 playback

The Even Hub SDK exposes microphone input (`audioControl`), not speaker output.
The glasses menu therefore gets **Read from here** when the hub has a speech
endpoint, and **Stop reading** while active. It reads the assistant reply at
the bottom of the visible 6-line window, then continues through newer assistant
replies until stopped. Playback uses the phone's HTML audio element, so a phone
speaker or connected headset plays it; the glasses show `Reading M4/10` in the
chat footer. The menu is available from every screen while reading so Stop is
always reachable. G2 uses the streamed formatter too: the first complete
sentence or clause starts phone audio while the rewrite continues, later segments append
while the current one plays, and the prepared-id chunk path remains the
fallback when no spoken version is used. If no completed assistant reply is
visible, the phone status reads `No assistant reply in view.`

## Parked follow-ups

Pick one up from here; do not start a parallel plan.

- [ ] **G2 read-aloud hardware run.** The simulator and phone preview cover the
  menu and retry, but input feel and phone-audio latency still need the glasses.
  Add read-aloud rows to [`g2-hardware-validation.md`](g2-hardware-validation.md)
  for `Read from here`, `Stop reading`, `Retry formatting`, the phone menu
  mirror, and first-audio latency, then record the results in that table.
- [ ] **First-audio telemetry.** Record `Listen` to the first audible sample on
  the web player and on G2, split into formatter wait, first synthesis, and
  playback start. Confirm the 350 ms loading cue covers the gap in both the
  batch and streamed paths.
- [ ] **Pronunciation stages.** Names, file paths, and house style, applied
  after formatting so the spoken rewrite stays separate from the displayed
  reply.
- [ ] **Upstream streaming TTS** as an alternative to per-segment requests.
- [ ] **VR playback** once the hardware audio path is confirmed.
