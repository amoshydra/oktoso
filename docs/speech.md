# Speech and TTS

Status: text preparation, the OpenAI-compatible engine adapter, the hub
route, Settings → Voice output, the Listen action, and the spoken-text preview
are shipped. G2/VR playback is next.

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
returns the audio bytes. It uses one request for the prepared text up to 8,000
spoken characters; Kokoro-FastAPI handles sentence boundary stitching on the
server. The `segments` list stays available for a future streaming player.

`POST /api/v1/speech` accepts:

```json
{ "text": "The reply text", "summarize": true }
```

- `text` is required and capped at 20,000 characters. The prepared spoken text
  is capped at 8,000.
- `summarize` overrides the saved enable switch for one request. When omitted,
  the Settings value decides. The saved `alwaysSummarize` flag chooses whether
  a summary runs for every reply or only when useful.
- `POST /api/v1/speech/preview` runs the same preparation but returns JSON:
  the final `text`, character counts, and the summary/code/truncation notes.
  It never contacts the TTS engine, so it is useful before pressing Listen.
- The response is `audio/*` with `Cache-Control: no-store`, the audio notes in
  `X-Oktoso-Speech-*` headers, and no persisted file or database row.
- The browser fetches the route with its normal bearer token and creates a
  short-lived `blob:` URL. No hub token is placed in an `<audio src>` or media
  URL. A `blob:` URL is the short-lived ticket.
- The route requires the phone `speech` scope. G2 does not have it until its
  audio playback path is confirmed.

## Text preparation

The shared package is `@amoshydra/oktoso-speech`, in `packages/speech`. It is
pure TypeScript and can run in the hub or a client.

`prepareSpeech(text, options)` returns:

- `text`: the final spoken text
- `segments`: sentence-boundary chunks for one or more audio requests
- `notes`: counts for code blocks, inline code, tables, images, URLs, HTML,
  emoji, summary use/failure, truncation, and stage failures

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

Defaults: 8,000 spoken characters, 900 characters per segment, and a summary
threshold of 2,000 raw characters.

## Summary hook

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

The hub wires the hook to the configured **reply** model: one non-streaming
`/chat/completions` call with the prompt, a 15-second cap, and at most 320
tokens. If reply assistance is off, unconfigured, or returns an error, the
summary is skipped and the stripped draft is read instead.

The summary is requested when the raw reply reaches the threshold, or when a
short reply is mostly block code or table content. **Always** passes a
threshold of zero, so every non-empty reply gets the same model call. A failed
or empty summary falls back to the stripped text instead of failing the turn.

`buildSpeechSummaryPrompt` asks for two to four spoken sentences, keeps
decisions, outcomes, names, numbers, inline code, links, and next actions, and
explicitly forbids reading fenced code blocks, tables, logs, and long
identifiers.

## Plugin boundaries

- `SpeechTextStage`: a pure text transform between stripping and chunking.
  Use it for pronunciation fixes, house style, or extra removal rules.
- `SpeechSummarizer`: injected LLM call. The caller owns the endpoint, key,
  prompt transport, and timeout.
- `SpeechService`: the OpenAI-compatible engine adapter. It owns the endpoint
  request, content type, timeout, and audio bytes; it does not know which
  sidecar or container serves the endpoint.
- The model root belongs to the engine sidecar, not the hub.

## Listen UI

A completed assistant message with text shows one quiet **Listen** action
beside Copy when Voice output is enabled. It is 28px on desktop and 44px on
mobile. One player serves the whole app:

- **Listen** fetches the audio and starts playback. Nothing autoplays.
- **Pause** and **Resume** keep the current position.
- **Stop** releases the audio and its `blob:` URL.
- Starting another reply stops the previous one. A route change stops playback.
- The action is absent while the message streams, and when Voice output is off.
- A quiet **Preview** action opens an inline, scrollable `Spoken text` panel
  with the exact prepared text and whether a summary was used. It is a
  disclosure, not a modal, and it can stay open while the reply is playing.
- An 11px note reports `Spoken summary`, `Read without summary`, `Block code
  skipped`, or `Trimmed to 8,000 characters`. Errors use the danger tone and an
  alert role instead of a toast.

## Next slices

1. G2/VR playback only after the hardware audio path is confirmed.
2. Optional streaming playback that consumes `segments` as they arrive.
3. Voice discovery and a sample button in Settings.
4. Pronunciation stages for names, file paths, and house style.
