import { describe, expect, it, vi } from "vitest";
import { HubClient } from "./hub-client";

describe("HubClient.replyOptions", () => {
  it("asks for compact options only when a G2 surface is given", async () => {
    let captured = "";
    const fetchImpl = (async (input: RequestInfo | URL) => {
      captured = String(input);
      return new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    const hub = new HubClient({ baseUrl: "http://hub", fetchImpl });

    await hub.replyOptions("desktop-opencode:ses_auth", "reply", "g2");
    expect(captured).toBe(
      "http://hub/api/v1/sessions/desktop-opencode%3Ases_auth/reply-options?mode=reply&surface=g2",
    );

    await hub.replyOptions("desktop-opencode:ses_auth");
    expect(captured).toBe(
      "http://hub/api/v1/sessions/desktop-opencode%3Ases_auth/reply-options?mode=reply",
    );

    await hub.replyOptions(
      "desktop-opencode:ses_auth",
      "answer",
      "g2",
      "msg_1:q1",
    );
    expect(captured).toBe(
      "http://hub/api/v1/sessions/desktop-opencode%3Ases_auth/reply-options?mode=answer&surface=g2&questionId=msg_1%3Aq1",
    );
  });
});

describe("HubClient.assistantModels", () => {
  it("requests read-aloud model discovery from the speech target", async () => {
    let captured = "";
    const fetchImpl = (async (input: RequestInfo | URL) => {
      captured = String(input);
      return new Response(
        JSON.stringify({
          data: { data: ["kokoro", "qwen3-tts"], baseUrl: "https://tts.example/v1" },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;
    const hub = new HubClient({
      baseUrl: "http://hub",
      token: "owner-token",
      fetchImpl,
    });

    await expect(hub.assistantModels("speech")).resolves.toEqual({
      data: ["kokoro", "qwen3-tts"],
      baseUrl: "https://tts.example/v1",
    });
    expect(captured).toBe(
      "http://hub/api/v1/settings/assistant/speech/models",
    );
  });
});

describe("HubClient.speak", () => {
  it("fetches audio as a blob and reads the preparation notes", async () => {
    let captured: { url: string; init: RequestInit | undefined } | undefined;
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      captured = { url: String(input), init };
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: {
          "content-type": "audio/mpeg",
          "x-oktoso-speech-summary": "used",
          "x-oktoso-speech-code-skipped": "true",
          "x-oktoso-speech-truncated": "false",
          "x-oktoso-speech-characters": "42",
        },
      });
    }) as typeof fetch;
    const hub = new HubClient({
      baseUrl: "http://hub",
      token: "owner-token",
      fetchImpl,
    });

    const result = await hub.speak({ text: "Read this." });

    expect(captured?.url).toBe("http://hub/api/v1/speech");
    const headers = new Headers(captured?.init?.headers);
    expect(headers.get("authorization")).toBe("Bearer owner-token");
    expect(JSON.parse(String(captured?.init?.body))).toEqual({
      text: "Read this.",
    });
    expect(result.blob.size).toBe(3);
    expect(result.mimeType).toBe("audio/mpeg");
    expect(result.summaryUsed).toBe(true);
    expect(result.codeSkipped).toBe(true);
    expect(result.truncated).toBe(false);
    expect(result.characters).toBe(42);
  });

  it("opens a progressive audio stream and reads notes", async () => {
    let captured: { url: string; init: RequestInit | undefined } | undefined;
    const payload = new Uint8Array([4, 5, 6]);
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      captured = { url: String(input), init };
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(payload);
          controller.close();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: {
          "content-type": "audio/mpeg",
          "x-oktoso-speech-summary": "used",
          "x-oktoso-speech-code-skipped": "false",
          "x-oktoso-speech-truncated": "false",
          "x-oktoso-speech-characters": "12",
        },
      });
    }) as typeof fetch;
    const hub = new HubClient({
      baseUrl: "http://hub",
      token: "owner-token",
      fetchImpl,
    });

    const result = await hub.speakStream({ preparedId: "prep-1", chunk: 0 });
    const reader = result.stream.getReader();
    const first = await reader.read();
    await reader.cancel();

    expect(captured?.url).toBe("http://hub/api/v1/speech/stream");
    const headers = new Headers(captured?.init?.headers);
    expect(headers.get("authorization")).toBe("Bearer owner-token");
    expect(headers.get("x-oktoso-speech-voice-tags")).toBe("split");
    expect(JSON.parse(String(captured?.init?.body))).toEqual({
      preparedId: "prep-1",
      chunk: 0,
    });
    expect(first.value).toEqual(payload);
    expect(result.mimeType).toBe("audio/mpeg");
    expect(result.summaryUsed).toBe(true);
    expect(result.characters).toBe(12);
  });

  it("lists speech voices", async () => {
    let captured = "";
    const fetchImpl = (async (input: RequestInfo | URL) => {
      captured = String(input);
      return new Response(
        JSON.stringify({
          data: [
            { id: "af_heart", name: "Heart" },
            { id: "am_michael" },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;
    const hub = new HubClient({
      baseUrl: "http://hub",
      token: "owner-token",
      fetchImpl,
    });

    const voices = await hub.speechVoices();

    expect(captured).toBe("http://hub/api/v1/speech/voices");
    expect(voices).toEqual([
      { id: "af_heart", name: "Heart" },
      { id: "am_michael" },
    ]);
  });

  it("parses streamed speech events", async () => {
    const preview = {
      id: "prepared-stream",
      text: "First sentence. Second sentence.",
      segments: ["First sentence.", "Second sentence."],
      characters: 34,
      originalCharacters: 60,
      summaryRequested: true,
      summaryUsed: true,
      summaryFailed: false,
      codeSkipped: false,
      truncated: false,
    };
    const frames =
      `event: segment\ndata: ${JSON.stringify({
        type: "segment",
        index: 0,
        text: "First sentence.",
      })}\n\n` +
      `event: segment\ndata: ${JSON.stringify({
        type: "segment",
        index: 1,
        text: "Second sentence.",
      })}\n\n` +
      `event: done\ndata: ${JSON.stringify({
        type: "done",
        preview,
      })}\n\n`;
    const encoded = new TextEncoder().encode(frames);
    let captured: { url: string; init: RequestInit | undefined } | undefined;
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      captured = { url: String(input), init };
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          for (let at = 0; at < encoded.length; at += 17) {
            controller.enqueue(encoded.slice(at, at + 17));
          }
          controller.close();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    }) as typeof fetch;
    const hub = new HubClient({
      baseUrl: "http://hub",
      token: "owner-token",
      fetchImpl,
    });

    const events = [];
    for await (const event of hub.speechPrepareStream({
      text: "The raw reply.",
    })) {
      events.push(event);
    }

    expect(captured?.url).toBe("http://hub/api/v1/speech/prepare/stream");
    expect(JSON.parse(String(captured?.init?.body))).toEqual({
      text: "The raw reply.",
    });
    expect(events).toEqual([
      { type: "segment", index: 0, text: "First sentence." },
      { type: "segment", index: 1, text: "Second sentence." },
      { type: "done", preview },
    ]);
  });

  it("keeps the streaming flag on segment events", async () => {
    const frames = `event: segment\ndata: ${JSON.stringify({
      type: "segment",
      index: 0,
      text: "First sentence.",
      streaming: true,
    })}\n\n`;
    const encoded = new TextEncoder().encode(frames);
    const fetchImpl = (async () => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoded);
          controller.close();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    }) as typeof fetch;
    const hub = new HubClient({ baseUrl: "http://hub", fetchImpl });
    const events = [];
    for await (const event of hub.speechPrepareStream({ text: "Raw." })) {
      events.push(event);
    }
    expect(events).toEqual([
      {
        type: "segment",
        index: 0,
        text: "First sentence.",
        streaming: true,
      },
    ]);
  });

  it("previews the prepared spoken text", async () => {
    let captured: { url: string; init: RequestInit | undefined } | undefined;
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      captured = { url: String(input), init };
      return new Response(
        JSON.stringify({
          data: {
            id: "prepared-1",
            text: "The build passed.",
            segments: ["The build passed."],
            characters: 16,
            originalCharacters: 30,
            summaryRequested: false,
            summaryUsed: false,
            summaryFailed: false,
            codeSkipped: false,
            truncated: false,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;
    const hub = new HubClient({
      baseUrl: "http://hub",
      token: "owner-token",
      fetchImpl,
    });

    const result = await hub.speechPrepare({ text: "The build passed." });

    expect(captured?.url).toBe("http://hub/api/v1/speech/prepare");
    expect(JSON.parse(String(captured?.init?.body))).toEqual({
      text: "The build passed.",
    });
    expect(result).toMatchObject({
      id: "prepared-1",
      text: "The build passed.",
      segments: ["The build passed."],
      characters: 16,
      summaryUsed: false,
      codeSkipped: false,
    });
  });

  it("surfaces a hub speech error", async () => {
    const fetchImpl = (async () =>
      new Response(
        JSON.stringify({
          error: {
            code: "speech_disabled",
            message: "Read-aloud is disabled in the hub settings",
            retryable: false,
          },
        }),
        { status: 409, headers: { "content-type": "application/json" } },
      )) as typeof fetch;
    const hub = new HubClient({ baseUrl: "", fetchImpl });

    await expect(hub.speak({ text: "Read this." })).rejects.toMatchObject({
      status: 409,
      code: "speech_disabled",
    });
  });
});

describe("HubClient.sendMessage", () => {
  it("sends answer metadata and an idempotency key", async () => {
    let captured: { url: string; init: RequestInit | undefined } | undefined;
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      captured = { url: String(input), init };
      return new Response(JSON.stringify({ accepted: true }), {
        status: 202,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;

    const hub = new HubClient({
      baseUrl: "http://hub",
      token: "owner-token",
      fetchImpl,
    });

    await hub.sendMessage(
      "desktop-opencode:ses_auth",
      {
        text: "Yes",
        answer: {
          questionId: "msg_1:q0",
          messageId: "msg_1",
          revision: "msg_1:abc123",
          choiceId: "msg_1:q0:c0",
          source: "boolean",
        },
      },
      { idempotencyKey: "answer-1" },
    );

    expect(captured?.url).toBe(
      "http://hub/api/v1/sessions/desktop-opencode%3Ases_auth/messages",
    );
    const headers = new Headers(captured?.init?.headers);
    expect(headers.get("authorization")).toBe("Bearer owner-token");
    expect(headers.get("idempotency-key")).toBe("answer-1");
    expect(JSON.parse(String(captured?.init?.body))).toMatchObject({
      text: "Yes",
      answer: {
        questionId: "msg_1:q0",
        messageId: "msg_1",
        revision: "msg_1:abc123",
        choiceId: "msg_1:q0:c0",
        source: "boolean",
      },
    });
  });

  it("surfaces conflict details from the hub", async () => {
    const fetchImpl = (async () =>
      new Response(
        JSON.stringify({
          error: {
            code: "conflict",
            message: "Question changed",
            retryable: false,
            details: { reason: "question_changed" },
          },
        }),
        {
          status: 409,
          headers: { "content-type": "application/json" },
        },
      )) as typeof fetch;

    const hub = new HubClient({ baseUrl: "", fetchImpl });
    await expect(
      hub.sendMessage("desktop-opencode:ses_auth", { text: "Yes" }),
    ).rejects.toMatchObject({
      status: 409,
      code: "conflict",
      details: { reason: "question_changed" },
    });
  });

  it("passes the abort signal to fetch", async () => {
    let captured: RequestInit | undefined;
    const fetchImpl = (async (
      _input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      captured = init;
      return new Response(JSON.stringify({ accepted: true }), {
        status: 202,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    const hub = new HubClient({ baseUrl: "http://hub", fetchImpl });
    const controller = new AbortController();

    await hub.sendMessage(
      "desktop-opencode:ses_auth",
      { text: "hello" },
      { signal: controller.signal },
    );

    expect(captured?.signal).toBe(controller.signal);
  });

  it("maps a timeout abort to a retryable timeout error", async () => {
    const fetchImpl = (async () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    }) as typeof fetch;
    const hub = new HubClient({ baseUrl: "http://hub", fetchImpl });

    await expect(
      hub.sendMessage(
        "desktop-opencode:ses_auth",
        { text: "hello" },
        { signal: AbortSignal.timeout(1_000) },
      ),
    ).rejects.toMatchObject({
      code: "timeout",
      retryable: true,
    });
  });

  it("requests question summaries with repeated refs", async () => {
    let url = "";
    const fetchImpl = (async (input: RequestInfo | URL) => {
      url = String(input);
      return new Response(JSON.stringify({ data: [], failed: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    const hub = new HubClient({
      baseUrl: "http://hub",
      token: "owner-token",
      fetchImpl,
    });
    await hub.questionSummaries(["desktop-opencode:ses_a", "openwebui:chat_b"]);
    expect(url).toBe(
      "http://hub/api/v1/questions?ref=desktop-opencode%3Ases_a&ref=openwebui%3Achat_b",
    );
  });
});

describe("HubClient.attachment", () => {
  it("fetches a provider attachment with the token", async () => {
    let captured: { url: string; init: RequestInit | undefined } | undefined;
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      captured = { url: String(input), init };
      return new Response(new Uint8Array([137, 80, 78, 71]), {
        status: 200,
        headers: { "content-type": "image/png" },
      });
    }) as typeof fetch;
    const hub = new HubClient({
      baseUrl: "http://hub",
      token: "owner-token",
      fetchImpl,
    });

    const blob = await hub.attachment(
      "desktop-opencode",
      "http://127.0.0.1:4096/api/files/shot.png",
    );

    expect(captured?.url).toBe(
      "http://hub/api/v1/attachments?provider=desktop-opencode&url=http%3A%2F%2F127.0.0.1%3A4096%2Fapi%2Ffiles%2Fshot.png",
    );
    const headers = new Headers(captured?.init?.headers);
    expect(headers.get("authorization")).toBe("Bearer owner-token");
    expect(headers.get("accept")).toBe("*/*");
    expect(captured?.init?.credentials).toBe("same-origin");
    expect(blob.type).toBe("image/png");
    expect(blob.size).toBe(4);
  });
});

describe("HubClient.sessionFile", () => {
  it("resolves a short file mention through the hub", async () => {
    let captured = "";
    const fetchImpl = (async (input: RequestInfo | URL) => {
      captured = String(input);
      return new Response(
        JSON.stringify({
          data: {
            status: "ambiguous",
            candidates: [
              { path: "src/status.ts", source: "search" },
              { path: "tests/status.ts", source: "search" },
            ],
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;
    const hub = new HubClient({
      baseUrl: "http://hub",
      token: "owner-token",
      fetchImpl,
    });

    const result = await hub.resolveSessionFile(
      "desktop-opencode:ses_auth",
      "status.ts",
      { limit: 10, filter: "tests" },
    );

    expect(captured).toBe(
      "http://hub/api/v1/sessions/desktop-opencode%3Ases_auth/files/resolve?path=status.ts&limit=10&filter=tests",
    );
    expect(result.status).toBe("ambiguous");
  });

  it("reads a session file with the token", async () => {
    let captured: { url: string; init: RequestInit | undefined } | undefined;
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      captured = { url: String(input), init };
      return new Response("# Plan\n", {
        status: 200,
        headers: { "content-type": "text/markdown" },
      });
    }) as typeof fetch;
    const hub = new HubClient({
      baseUrl: "http://hub",
      token: "owner-token",
      fetchImpl,
    });

    const blob = await hub.sessionFile(
      "desktop-opencode:ses_a",
      "notes/plan.md",
    );

    expect(captured?.url).toBe(
      "http://hub/api/v1/sessions/desktop-opencode%3Ases_a/files?path=notes%2Fplan.md",
    );
    const headers = new Headers(captured?.init?.headers);
    expect(headers.get("authorization")).toBe("Bearer owner-token");
    expect(blob.type).toBe("text/markdown");
  });
});

describe("HubClient.transcribe", () => {
  it("posts multipart audio and returns the transcript", async () => {
    let captured: { url: string; init: RequestInit | undefined } | undefined;
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      captured = { url: String(input), init };
      return new Response(
        JSON.stringify({
          data: { text: "hello from the hub", model: "whisper-1" },
        }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      );
    }) as typeof fetch;
    const hub = new HubClient({
      baseUrl: "http://hub",
      token: "owner-token",
      fetchImpl,
    });

    const result = await hub.transcribe(
      new Blob([new Uint8Array([1, 2, 3])], { type: "audio/webm" }),
      { language: "en" },
    );

    expect(result).toEqual({
      text: "hello from the hub",
      model: "whisper-1",
    });
    expect(captured?.url).toBe("http://hub/api/v1/transcribe");
    const headers = new Headers(captured?.init?.headers);
    expect(headers.get("authorization")).toBe("Bearer owner-token");
    expect(headers.get("accept")).toBe("application/json");
    expect(captured?.init?.credentials).toBe("same-origin");
    const form = captured?.init?.body as FormData;
    expect(form.get("language")).toBe("en");
    const file = form.get("audio") as File;
    expect(file.name).toBe("audio.webm");
    expect(file.type).toBe("audio/webm");
    expect(file.size).toBe(3);
  });

  it("surfaces transcription capability errors", async () => {
    const fetchImpl = (async () =>
      new Response(
        JSON.stringify({
          error: {
            code: "transcription_disabled",
            message: "Voice transcription is disabled in the hub settings",
            retryable: false,
          },
        }),
        {
          status: 409,
          headers: { "content-type": "application/json" },
        },
      )) as typeof fetch;
    const hub = new HubClient({ baseUrl: "", fetchImpl });
    await expect(
      hub.transcribe(new Blob([new Uint8Array([1])], { type: "audio/webm" })),
    ).rejects.toMatchObject({
      status: 409,
      code: "transcription_disabled",
    });
  });
});

describe("HubClient.attachments and branches", () => {
  it("uploads an attachment as multipart", async () => {
    let captured: { url: string; init: RequestInit | undefined } | undefined;
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      captured = { url: String(input), init };
      return new Response(
        JSON.stringify({
          data: {
            id: "att_1",
            name: "notes.txt",
            mimeType: "text/plain",
            size: 5,
            createdAt: 1,
          },
        }),
        { status: 201, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;
    const hub = new HubClient({ baseUrl: "http://hub", token: "token", fetchImpl });

    const attachment = await hub.uploadAttachment(
      new File(["hello"], "notes.txt", { type: "text/plain" }),
    );
    expect(attachment).toMatchObject({ id: "att_1", name: "notes.txt" });
    expect(captured?.url).toBe("http://hub/api/v1/attachments");
    expect(captured?.init?.method).toBe("POST");
    const headers = new Headers(captured?.init?.headers);
    expect(headers.get("authorization")).toBe("Bearer token");
    const form = captured?.init?.body as FormData;
    const file = form.get("file") as File;
    expect(file.name).toBe("notes.txt");
    expect(file.type).toBe("text/plain");
  });

  it("uses XHR in a browser to report upload progress and support abort", async () => {
    class FakeXhr {
      static last: FakeXhr | undefined;
      upload: {
        onprogress?: (event: ProgressEvent) => void;
        onload?: () => void;
      } = {};
      method = "";
      url = "";
      headers: Record<string, string> = {};
      timeout = 0;
      withCredentials = false;
      status = 0;
      responseText = "";
      aborted = false;
      onload?: () => void;
      onerror?: () => void;
      ontimeout?: () => void;
      onabort?: () => void;

      open(method: string, url: string): void {
        this.method = method;
        this.url = url;
      }

      setRequestHeader(name: string, value: string): void {
        this.headers[name] = value;
      }

      abort(): void {
        this.aborted = true;
        this.onabort?.();
      }

      send(body: FormData): void {
        FakeXhr.last = this;
        const file = body.get("file") as File;
        expect(file.name).toBe("notes.txt");
        this.upload.onprogress?.({
          lengthComputable: true,
          loaded: 5,
          total: 10,
        } as ProgressEvent);
        this.upload.onload?.();
        queueMicrotask(() => {
          this.status = 201;
          this.responseText = JSON.stringify({
            data: {
              id: "att_xhr",
              name: "notes.txt",
              mimeType: "text/plain",
              size: 5,
              createdAt: 1,
            },
          });
          this.onload?.();
        });
      }
    }
    vi.stubGlobal("XMLHttpRequest", FakeXhr);
    try {
      const hub = new HubClient({ baseUrl: "http://hub", token: "token" });
      const progress: Array<[number, number]> = [];
      const attachment = await hub.uploadAttachment(
        new File(["hello"], "notes.txt", { type: "text/plain" }),
        { onProgress: (loaded, total) => progress.push([loaded, total]) },
      );
      expect(attachment.id).toBe("att_xhr");
      expect(progress).toEqual([
        [5, 10],
        [5, 5],
      ]);
      expect(FakeXhr.last?.method).toBe("POST");
      expect(FakeXhr.last?.url).toBe("http://hub/api/v1/attachments");
      expect(FakeXhr.last?.headers.Authorization).toBe("Bearer token");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("lists, switches, and forks branches", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      if (
        String(input).endsWith("/branches") &&
        (init?.method === undefined || init.method === "GET")
      ) {
        return new Response(
          JSON.stringify({
            data: [
              {
                messageId: "msg_b",
                parentId: "msg_user",
                role: "assistant",
                siblingIds: ["msg_a", "msg_b"],
                index: 1,
                count: 2,
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (String(input).endsWith("/fork")) {
        return new Response(
          JSON.stringify({
            data: {
              ref: "desktop-opencode:ses_child",
              providerID: "desktop-opencode",
              nativeID: "ses_child",
              title: "Fork",
              status: "idle",
              unread: false,
              createdAt: 1,
              updatedAt: 2,
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (String(input).endsWith("/retry/preview?messageId=msg_b")) {
        return new Response(JSON.stringify({ preservesHistory: false }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ accepted: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    const hub = new HubClient({ baseUrl: "http://hub", token: "token", fetchImpl });

    const points = await hub.branches("desktop-opencode:ses_auth");
    expect(points).toHaveLength(1);
    expect(points[0]?.messageId).toBe("msg_b");

    await hub.switchBranch("desktop-opencode:ses_auth", "msg_a");
    expect(calls[1]?.url).toBe(
      "http://hub/api/v1/sessions/desktop-opencode%3Ases_auth/branches",
    );
    expect(calls[1]?.init?.method).toBe("POST");
    expect(JSON.parse(String(calls[1]?.init?.body))).toEqual({
      siblingId: "msg_a",
    });

    const retried = await hub.retryMessage(
      "desktop-opencode:ses_auth",
      "msg_b",
    );
    expect(retried).toEqual({ accepted: true });
    expect(calls[2]?.url).toBe(
      "http://hub/api/v1/sessions/desktop-opencode%3Ases_auth/retry",
    );
    expect(JSON.parse(String(calls[2]?.init?.body))).toEqual({
      messageId: "msg_b",
    });

    const preview = await hub.retryPreview(
      "desktop-opencode:ses_auth",
      "msg_b",
    );
    expect(preview).toEqual({ preservesHistory: false });
    expect(calls[3]?.url).toBe(
      "http://hub/api/v1/sessions/desktop-opencode%3Ases_auth/retry/preview?messageId=msg_b",
    );
    expect(calls[3]?.init?.method ?? "GET").toBe("GET");

    const child = await hub.forkSession("desktop-opencode:ses_auth", {
      before: "msg_answer",
    });
    expect(child.ref).toBe("desktop-opencode:ses_child");
    expect(calls[4]?.url).toBe(
      "http://hub/api/v1/sessions/desktop-opencode%3Ases_auth/fork",
    );
    expect(JSON.parse(String(calls[4]?.init?.body))).toEqual({
      before: "msg_answer",
    });
  });
});

describe("HubClient.setSessionSelection", () => {
  it("posts the model and agent and returns the updated session", async () => {
    let captured: { url: string; init: RequestInit | undefined } | undefined;
    const session = {
      ref: "desktop-opencode:ses_auth",
      providerID: "desktop-opencode",
      nativeID: "ses_auth",
      title: "Fix auth race",
      agent: "plan",
      model: "commandcode/claude-sonnet#high",
      status: "idle",
      unread: false,
      createdAt: 1,
      updatedAt: 2,
    };
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      captured = { url: String(input), init };
      return new Response(JSON.stringify(session), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    const hub = new HubClient({
      baseUrl: "http://hub",
      token: "owner-token",
      fetchImpl,
    });

    const updated = await hub.setSessionSelection(session.ref, {
      agent: "plan",
      model: "commandcode/claude-sonnet#high",
    });

    expect(captured?.url).toBe(
      "http://hub/api/v1/sessions/desktop-opencode%3Ases_auth/selection",
    );
    expect(JSON.parse(String(captured?.init?.body))).toEqual({
      agent: "plan",
      model: "commandcode/claude-sonnet#high",
    });
    expect(updated).toMatchObject({
      agent: "plan",
      model: "commandcode/claude-sonnet#high",
    });
  });
});

describe("HubClient.moveSession", () => {
  it("posts the target directory and returns the moved session", async () => {
    let captured: { url: string; init: RequestInit | undefined } | undefined;
    const session = {
      ref: "desktop-opencode:ses_auth",
      providerID: "desktop-opencode",
      nativeID: "ses_auth",
      title: "Fix auth race",
      project: "3d-kitchen",
      directory: "/home/me/3d-kitchen",
      status: "idle",
      unread: false,
      createdAt: 1,
      updatedAt: 2,
    };
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      captured = { url: String(input), init };
      return new Response(JSON.stringify(session), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    const hub = new HubClient({
      baseUrl: "http://hub",
      token: "owner-token",
      fetchImpl,
    });

    const moved = await hub.moveSession(
      session.ref,
      "/home/me/3d-kitchen",
    );

    expect(captured?.url).toBe(
      "http://hub/api/v1/sessions/desktop-opencode%3Ases_auth/move",
    );
    expect(JSON.parse(String(captured?.init?.body))).toEqual({
      directory: "/home/me/3d-kitchen",
    });
    expect(moved.directory).toBe("/home/me/3d-kitchen");
  });
});

describe("HubClient.archiveSession", () => {
  it("posts to archive and deletes to unarchive", async () => {
    const calls: Array<{ url: string; method: string | undefined }> = [];
    const session = {
      ref: "desktop-opencode:ses_auth",
      providerID: "desktop-opencode",
      nativeID: "ses_auth",
      title: "Fix auth race",
      status: "idle",
      unread: false,
      createdAt: 1,
      updatedAt: 2,
    };
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), method: init?.method });
      return new Response(JSON.stringify(session), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    const hub = new HubClient({
      baseUrl: "http://hub",
      token: "owner-token",
      fetchImpl,
    });

    await hub.archiveSession(session.ref);
    await hub.unarchiveSession(session.ref);

    expect(calls).toEqual([
      {
        url: "http://hub/api/v1/sessions/desktop-opencode%3Ases_auth/archive",
        method: "POST",
      },
      {
        url: "http://hub/api/v1/sessions/desktop-opencode%3Ases_auth/archive",
        method: "DELETE",
      },
    ]);
  });
});

describe("HubClient.editMessage", () => {
  it("posts the target message and edited text", async () => {
    let captured: { url: string; init: RequestInit | undefined } | undefined;
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      captured = { url: String(input), init };
      return new Response(
        JSON.stringify({ accepted: true, messageID: "assistant_sibling" }),
        { status: 202, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;
    const hub = new HubClient({
      baseUrl: "http://hub",
      token: "owner-token",
      fetchImpl,
    });

    const result = await hub.editMessage(
      "openwebui:chat_auth",
      "message_1",
      "Edited message",
    );

    expect(captured?.url).toBe(
      "http://hub/api/v1/sessions/openwebui%3Achat_auth/edit",
    );
    expect(JSON.parse(String(captured?.init?.body))).toEqual({
      messageId: "message_1",
      text: "Edited message",
    });
    expect(result).toEqual({ accepted: true, messageID: "assistant_sibling" });
  });
});

describe("HubClient.startTemplate", () => {
  it("posts to the template start route and reads the bare session", async () => {
    let captured: { url: string; init: RequestInit | undefined } | undefined;
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      captured = { url: String(input), init };
      return new Response(
        JSON.stringify({
          ref: "desktop-opencode:ses_tpl",
          providerID: "desktop-opencode",
          nativeID: "ses_tpl",
          title: "Nightly review",
        }),
        { status: 201, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;
    const hub = new HubClient({
      baseUrl: "http://hub",
      token: "owner-token",
      fetchImpl,
    });

    const session = await hub.startTemplate("nightly review");

    expect(captured?.url).toBe(
      "http://hub/api/v1/automation/templates/nightly%20review/start",
    );
    expect(captured?.init?.method).toBe("POST");
    expect(session.ref).toBe("desktop-opencode:ses_tpl");
  });
});

describe("HubClient.deleteSession", () => {
  it("deletes the session by ref", async () => {
    let captured: { url: string; method: string | undefined } | undefined;
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      captured = { url: String(input), method: init?.method };
      return new Response(null, { status: 204 });
    }) as typeof fetch;
    const hub = new HubClient({
      baseUrl: "http://hub",
      token: "owner-token",
      fetchImpl,
    });

    await hub.deleteSession("desktop-opencode:ses_auth");

    expect(captured).toEqual({
      url: "http://hub/api/v1/sessions/desktop-opencode%3Ases_auth",
      method: "DELETE",
    });
  });
});

describe("HubClient batched reads and retries", () => {
  it("reads the boot snapshot and a session thread in one request each", async () => {
    const urls: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      urls.push(String(input));
      return new Response(
        JSON.stringify({
          version: "test",
          auth: { kind: "owner" },
          health: { ok: true },
          session: { ref: "desktop-opencode:ses_auth" },
          messages: { data: [], cursor: { previous: null, next: null } },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;
    const hub = new HubClient({ baseUrl: "http://hub", fetchImpl });

    await hub.snapshot();
    await hub.thread("desktop-opencode:ses_auth", {
      limit: 50,
      order: "desc",
      after: "msg_1",
      includeLast: true,
    });

    expect(urls).toEqual([
      "http://hub/api/v1/snapshot",
      "http://hub/api/v1/sessions/desktop-opencode%3Ases_auth/thread?after=msg_1&includeLast=true&limit=50&order=desc",
    ]);
  });

  it("falls back to individual reads when an older hub lacks snapshot", async () => {
    const urls: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      if (url.endsWith("/api/v1/snapshot")) {
        return new Response(
          JSON.stringify({
            error: {
              code: "forbidden",
              message: "This device profile cannot access admin",
              retryable: false,
            },
          }),
          { status: 403, headers: { "content-type": "application/json" } },
        );
      }
      const body = url.endsWith("/api/v1/auth/check")
        ? {
            ok: true,
            version: "old",
            auth: { kind: "session", profile: "phone", scopes: [], expiresAt: 1 },
          }
        : url.endsWith("/api/v1/health")
          ? { ok: true, version: "old", pid: 1, uptimeMs: 1, startedAt: 0, eventSeq: 4 }
          : url.endsWith("/api/v1/providers")
            ? { data: [] }
            : url.endsWith("/api/v1/diagnostics")
              ? { version: "old", node: "v24", uptimeMs: 1, startedAt: 0, providers: [], events: { lastSeq: 4, bufferSize: 0, subscribers: 0 }, storage: { kind: "memory" } }
              : url.endsWith("/api/v1/attention")
                ? { data: [] }
                : url.endsWith("/api/v1/automation/approvals")
                  ? { data: [] }
                  : url.endsWith("/api/v1/settings/assistant")
                    ? { data: { reply: { enabled: false, baseUrl: "", model: "", timeoutMs: 1000, disableThinking: true }, transcription: { enabled: false, baseUrl: "", model: "", timeoutMs: 1000 }, speech: { enabled: false, baseUrl: "", model: "", voice: "", format: "mp3", speed: 1, timeoutMs: 1000, summarize: false, alwaysSummarize: false, instruct: "", capabilities: { voiceInstruct: false, voiceGender: false, streaming: false }, formatter: { enabled: false, baseUrl: "", model: "", timeoutMs: 1000, disableThinking: true } }, agent: { enabled: false, baseUrl: "", model: "", timeoutMs: 1000, maxContextMessages: 10, allowWrite: false } } }
                    : { data: { enabled: false, model: "m", readOnly: true, canWrite: false, maxContextMessages: 10 } };
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    const hub = new HubClient({ baseUrl: "http://hub", fetchImpl });

    const snapshot = await hub.snapshot();

    expect(snapshot.version).toBe("old");
    expect(snapshot.health.eventSeq).toBe(4);
    expect(urls.some((url) => url.endsWith("/api/v1/auth/check"))).toBe(true);
    expect(urls.some((url) => url.endsWith("/api/v1/attention"))).toBe(true);
  });

  it("retries an idempotent GET after a transport failure", async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      if (calls === 1) throw new TypeError("failed to fetch");
      return new Response(
        JSON.stringify({
          version: "test",
          auth: { kind: "owner" },
          health: { ok: true },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;
    const hub = new HubClient({
      baseUrl: "http://hub",
      fetchImpl,
      retries: 1,
    });

    await expect(hub.snapshot()).resolves.toMatchObject({ version: "test" });
    expect(calls).toBe(2);
  });
});

describe("HubClient.setSessionArchived", () => {
  it("patches the hub-owned archive flag", async () => {
    let captured: { url: string; method: string | undefined; body?: unknown } | undefined;
    const session = {
      ref: "desktop-opencode:ses_auth",
      providerID: "desktop-opencode",
      nativeID: "ses_auth",
      title: "Fix auth race",
      status: "idle",
      unread: false,
      archived: true,
      createdAt: 1,
      updatedAt: 2,
    };
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      captured = {
        url: String(input),
        method: init?.method,
        ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}),
      };
      return new Response(JSON.stringify(session), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    const hub = new HubClient({
      baseUrl: "http://hub",
      token: "owner-token",
      fetchImpl,
    });

    await hub.setSessionArchived("desktop-opencode:ses_auth", true);

    expect(captured).toEqual({
      url: "http://hub/api/v1/sessions/desktop-opencode%3Ases_auth",
      method: "PATCH",
      body: { archived: true },
    });
  });
});


describe("HubClient.glassTranscript", () => {
  it("requests the compact glass transcript projection", async () => {
    const captured: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      captured.push(String(input));
      return new Response(
        JSON.stringify({
          data: [],
          cursor: { next: null, previous: null },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;
    const hub = new HubClient({ baseUrl: "http://hub", fetchImpl });

    await hub.glassTranscript("desktop-opencode:ses_auth");
    await hub.glassTranscript("desktop-opencode:ses_auth", { cursor: "raw-2" });

    expect(captured).toEqual([
      "http://hub/api/v1/sessions/desktop-opencode%3Ases_auth/glass-transcript",
      "http://hub/api/v1/sessions/desktop-opencode%3Ases_auth/glass-transcript?cursor=raw-2",
    ]);
  });
});
