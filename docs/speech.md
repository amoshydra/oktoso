# Speech and TTS

Status: text preparation module shipped. The engine, API, and Listen UI are
next.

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

## Text preparation

The shared package is `@amoshydra/oktoso-speech`, in `packages/speech`. It is
pure TypeScript and can run in the hub or a client.

`prepareSpeech(text, options)` returns:

- `text`: the final spoken text
- `segments`: sentence-boundary chunks for one or more audio requests
- `notes`: counts for code blocks, inline code, tables, images, URLs, HTML,
  emoji, summary use/failure, truncation, and stage failures

Behavior:

- Fenced code, inline code, pipe tables, raw HTML, bare URLs, link
  destinations, image destinations, emoji, heading markers, list markers, and
  blockquote markers are removed.
- Link labels and image alt text are kept because they usually carry meaning.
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

The summary is requested when the raw reply reaches the threshold, or when a
short reply is mostly code/table content. A failed or empty summary falls back
to the stripped text instead of failing the turn.

`buildSpeechSummaryPrompt` asks for two to four spoken sentences, keeps
decisions, outcomes, names, numbers, and next actions, and explicitly forbids
reading code, commands, paths, URLs, tables, logs, and long identifiers.

## Plugin boundaries

- `SpeechTextStage`: a pure text transform between stripping and chunking.
  Use it for pronunciation fixes, house style, or extra removal rules.
- `SpeechSummarizer`: injected LLM call. The caller owns the endpoint, key,
  prompt transport, and timeout.
- `SpeechEngine` (next): synthesize segments, list voices, and report
  capabilities. The first implementation is the OpenAI-compatible adapter for
  Kokoro-FastAPI.
- The model root belongs to the engine sidecar, not the hub.

## Next slices

1. Hub `SpeechEngine` interface and the OpenAI-compatible adapter.
2. Settings → Assistant → Voice output, with Kokoro-FastAPI defaults.
3. `POST /api/v1/speech` with text limits, timeout, no persistence, and a
   short-lived audio URL.
4. Assistant-message **Listen** action: one at a time, play/pause/stop, no
   autoplay, stop on navigation, and a `Summary`/`Code skipped` note.
5. G2/VR playback only after the hardware audio path is confirmed.
