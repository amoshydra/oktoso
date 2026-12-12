import { describe, expect, it } from "vitest";
import { isMarkupDominant, markupLanguage } from "./markdown";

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
