import { describe, expect, it } from "vitest";
import {
  extractWrapperBlocks,
  isJsonDocument,
  isMarkupDominant,
  markupLanguage,
  splitMarkdownBlocks,
} from "./markdown";

describe("markup detection", () => {
  it("treats a multi-line tool wrapper as dominant markup", () => {
    const text = `<untrusted_tool_result>
{"ok":true}
</untrusted_tool_result>`;

    expect(isMarkupDominant(text)).toBe(true);
    expect(markupLanguage(text)).toBe("xml");
  });

  it("treats a full HTML document as HTML", () => {
    const text = `<!doctype html>
<html><body><h1>Hello</h1></body></html>`;

    expect(isMarkupDominant(text)).toBe(true);
    expect(markupLanguage(text)).toBe("html");
  });

  it("does not fence inline tags in prose", () => {
    expect(isMarkupDominant("Use <b>bold</b> and <br> here.")).toBe(false);
    expect(isMarkupDominant("<b>bold</b>")).toBe(false);
  });

  it("treats an unclosed tool wrapper as dominant", () => {
    const text = `<tool_call>
{"name":"terminal"}`;

    expect(isMarkupDominant(text)).toBe(true);
  });

  it("leaves plain markdown alone", () => {
    expect(isMarkupDominant("**bold** and `code`")).toBe(false);
  });
});

describe("json documents", () => {
  it("detects a whole-message object and array", () => {
    expect(isJsonDocument('{"ok":true,"items":[1,2]}')).toBe(true);
    expect(isJsonDocument('[{"name":"disk"},{"name":"clock"}]')).toBe(true);
    expect(isJsonDocument('  {\n  "ok": true\n}\n')).toBe(true);
  });

  it("rejects prose, scalars, and fenced json", () => {
    expect(isJsonDocument("The result is {\"ok\":true}.")).toBe(false);
    expect(isJsonDocument("42")).toBe(false);
    expect(isJsonDocument('"just a sentence"')).toBe(false);
    expect(isJsonDocument('```json\n{"ok":true}\n```')).toBe(false);
    expect(isJsonDocument('{"ok":true,}')).toBe(false);
  });

  it("rejects an oversized document", () => {
    expect(isJsonDocument(`{"value":"${"x".repeat(512_001)}"}`)).toBe(false);
  });
});

describe("incremental block splitting", () => {
  it("splits top-level blocks without breaking fences or loose lists", () => {
    const blocks = splitMarkdownBlocks(
      "# Title\n\nFirst paragraph\nline two.\n\n- one\n\n- two\n\n```ts\nconst a = 1;\n\nconst b = 2;\n```\n\n| a | b |\n| - | - |\n| 1 | 2 |",
    );
    expect(blocks).toHaveLength(5);
    expect(blocks?.[0]).toContain("# Title");
    expect(blocks?.[2]).toContain("- one");
    expect(blocks?.[2]).toContain("- two");
    expect(blocks?.[3]).toContain("const b = 2;");
    expect(blocks?.[4]).toContain("| 1 | 2 |");
  });

  it("falls back to the full renderer for special message shapes", () => {
    expect(splitMarkdownBlocks('{"ok":true}')).toBeUndefined();
    expect(
      splitMarkdownBlocks(
        "<oktoso-relay>\nhello\n</oktoso-relay>\n\nNext paragraph.",
      ),
    ).toBeUndefined();
    expect(
      splitMarkdownBlocks("First.\n\n[ref]: https://example.com\n\nSee [ref]."),
    ).toBeUndefined();
    expect(splitMarkdownBlocks("One short paragraph.")).toBeUndefined();
  });
});

describe("paired wrapper extraction", () => {
  it("keeps a relay reply spanning blank lines and lists together", () => {
    const text = `Committed. Replying.\n\n<oktoso-relay-reply id="hnd_test">\nFirst line.\n\nScope:\n- a.ts\n- b.ts\n</oktoso-relay-reply>\n\nFor your records: done.`;
    const result = extractWrapperBlocks(text);

    expect(result.blocks).toHaveLength(1);
    expect(result.blocks[0].language).toBe("xml");
    expect(result.blocks[0].raw).toContain("- a.ts");
    expect(result.blocks[0].raw).toContain("</oktoso-relay-reply>");
    expect(result.text).toContain("For your records: done.");
    expect(result.text).not.toContain("Scope:");
  });

  it("does not extract an inline code example", () => {
    const text = `The envelope \`<oktoso-relay-reply id="x">A</oktoso-relay-reply>\` is textual.`;
    expect(extractWrapperBlocks(text).blocks).toHaveLength(0);
  });

  it("does not extract an indented code sample", () => {
    const text = `Example:\n\n    <oktoso-relay-reply id="x">\n    A\n    </oktoso-relay-reply>`;
    expect(extractWrapperBlocks(text).blocks).toHaveLength(0);
  });

  it("does not extract a wrapper shown inside a code fence", () => {
    const text = `Example:\n\n\`\`\`html\n<oktoso-relay-reply id="x">\nA\n</oktoso-relay-reply>\n\`\`\``;
    expect(extractWrapperBlocks(text).blocks).toHaveLength(0);
  });

  it("extracts multiple wrappers independently", () => {
    const text = `<untrusted_tool_result>\nA\n</untrusted_tool_result>\n\nBetween.\n\n<oktoso-relay>\nB\n</oktoso-relay>`;
    const result = extractWrapperBlocks(text);
    expect(result.blocks).toHaveLength(2);
    expect(result.text).toContain("Between.");
  });
});
