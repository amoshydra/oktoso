import { describe, expect, it } from "vitest";
import {
  BASE64_RUN_LIMIT,
  formatJsonSource,
  INLINE_LIMIT,
  isJsonDocument,
  payloadStubHtml,
  planPayload,
} from "./payload";

describe("json formatting", () => {
  it("only moves whitespace", () => {
    const source =
      '{"a":1,"a":2,"big":12345678901234567890,"escaped":"a\\"b","unicode":"\\u00e9"}';
    const formatted = formatJsonSource(source);

    expect(formatted).toContain('"a": 1');
    expect(formatted).toContain('"a": 2');
    expect(formatted).toContain("12345678901234567890");
    expect(formatted).toContain('"a\\"b"');
    expect(formatted).toContain('"\\u00e9"');
    expect(formatted.split("\n").length).toBeGreaterThan(1);
    expect(formatted.replace(/\s+/g, "")).toBe(source.replace(/\s+/g, ""));
  });

  it("keeps empty containers compact", () => {
    expect(formatJsonSource("{}")).toBe("{}");
    expect(formatJsonSource("[]")).toBe("[]");
    expect(formatJsonSource('{"a":{},"b":[]}')).toBe('{\n  "a": {},\n  "b": []\n}');
  });
});

describe("payload planning", () => {
  it("formats a small whole-message JSON", () => {
    expect(planPayload('{"ok":true}')).toEqual({ runs: [], json: true });
    expect(isJsonDocument('{"ok":true}')).toBe(true);
  });

  it("stubs a JSON document above the inline budget", () => {
    const text = `{"value":"${"x".repeat(INLINE_LIMIT)}"}`;
    const plan = planPayload(text);
    expect(plan.whole?.kind).toBe("json");
    expect(plan.whole?.start).toBe(0);
    expect(plan.whole?.end).toBe(text.length);
  });

  it("stubs a whole base64 run", () => {
    const text = "A".repeat(BASE64_RUN_LIMIT + 4);
    const plan = planPayload(text);
    expect(plan.whole?.kind).toBe("base64");
    expect(plan.whole?.decoded).toBeGreaterThan(0);
  });

  it("stubs a base64 run inside prose and keeps its offsets", () => {
    const value = `${"B".repeat(BASE64_RUN_LIMIT + 4)}`;
    const text = `The tool returned ${value} as a blob.`;
    const plan = planPayload(text);
    expect(plan.whole).toBeUndefined();
    expect(plan.runs).toHaveLength(1);
    expect(text.slice(plan.runs[0].start, plan.runs[0].end)).toBe(value);
    const html = payloadStubHtml(plan.runs[0]);
    expect(html).toContain("Base64 data");
    expect(html).toContain("data-payload-download");
  });

  it("stubs a fenced code block above the inline budget", () => {
    const code = "const x = 1;\n".repeat(Math.ceil(INLINE_LIMIT / 12));
    const text = `\`\`\`ts\n${code}\`\`\``;
    const plan = planPayload(text);
    expect(plan.whole).toBeUndefined();
    expect(plan.runs).toHaveLength(1);
    expect(plan.runs[0].kind).toBe("code");
    expect(plan.runs[0].language).toBe("ts");
    expect(text.slice(plan.runs[0].start, plan.runs[0].end)).toBe(code);
    expect(plan.runs[0].replaceStart).toBe(0);
    expect(plan.runs[0].replaceEnd).toBe(text.length);
  });

  it("keeps prose around a large fence", () => {
    const code = "const x = 1;\n".repeat(Math.ceil(INLINE_LIMIT / 12));
    const text = `Here it is:\n\n\`\`\`ts\n${code}\`\`\`\n\nUse it well.`;
    const plan = planPayload(text);
    expect(plan.whole).toBeUndefined();
    expect(plan.runs).toHaveLength(1);
    const stub = plan.runs[0];
    expect(text.slice(stub.replaceStart, stub.replaceEnd)).toBe(
      text.slice(text.indexOf("```"), text.lastIndexOf("```") + 3),
    );
    expect(stub.bytes).toBe(code.length);
  });

  it("leaves a data URL under its budget alone", () => {
    const url = `data:image/png;base64,${"C".repeat(10_000)}`;
    expect(planPayload(url).whole).toBeUndefined();
    expect(planPayload(url).runs).toHaveLength(0);
  });

  it("stubs prose above the inline budget", () => {
    const plan = planPayload("word ".repeat(INLINE_LIMIT));
    expect(plan.whole?.kind).toBe("message");
  });
});
