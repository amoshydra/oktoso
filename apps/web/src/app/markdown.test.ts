import { describe, expect, it } from "vitest";
import {
  isJsonDocument,
  isMarkupDominant,
  markupLanguage,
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
