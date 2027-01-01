import DOMPurify from "dompurify";
import { marked, Renderer } from "marked";
import {
  FORMATTED_LIMIT,
  fenceSpans,
  formatJsonSource,
  lineCount,
  payloadStubHtml,
  planPayload,
  type PayloadStub,
} from "./payload";
import {
  attachmentProxyPath,
  previewableFilePath,
  resolveSessionResource,
  type ResourceContext,
} from "./urls";
import { sessionPreviewHref } from "./router";

export { isJsonDocument } from "./payload";

const TRANSPARENT_PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

marked.setOptions({
  gfm: true,
  breaks: true,
});

const BLOCK_MARKUP_TAGS = new Set([
  "html",
  "head",
  "body",
  "div",
  "p",
  "table",
  "pre",
  "blockquote",
  "ul",
  "ol",
  "li",
  "section",
  "article",
  "main",
  "header",
  "footer",
  "form",
  "video",
  "audio",
  "img",
  "source",
  "picture",
  "iframe",
  "script",
  "style",
  "meta",
  "link",
  "title",
  "tool_call",
  "untrusted_tool_result",
  "module",
  "cell",
]);

const HTML_MARKUP_TAGS = new Set([
  "html",
  "head",
  "body",
  "div",
  "p",
  "table",
  "pre",
  "video",
  "audio",
  "img",
  "source",
  "picture",
  "meta",
  "link",
  "title",
  "style",
  "script",
]);

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * A message that is mostly markup, rather than prose with an embedded block.
 * Those are fenced as one output block before Markdown parsing so an unclosed
 * tag cannot split or swallow what follows.
 */
export function isMarkupDominant(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed.startsWith("<")) return false;
  if (/^<(!doctype|\?xml|!--)/i.test(trimmed)) return true;
  const tags = trimmed.match(/<([A-Za-z][\w:.-]*)\b[^<>]*>/g) ?? [];
  if (tags.length === 0) return false;
  const first =
    /^<([A-Za-z][\w:.-]*)/.exec(trimmed)?.[1]?.toLowerCase() ?? "";
  if (BLOCK_MARKUP_TAGS.has(first)) return true;
  const lines = trimmed.split("\n").filter((line) => line.trim());
  const prose = lines.filter((line) => !/[<>]/.test(line)).length;
  return (tags.length >= 2 && lines.length > 1) || (prose === 0 && lines.length > 1);
}

export function markupLanguage(text: string): "html" | "xml" {
  const head = text.trimStart().slice(0, 200).toLowerCase();
  if (/^<!doctype html/.test(head) || /^<html/.test(head)) return "html";
  const tag = /^<([a-z][\w:.-]*)/.exec(head)?.[1];
  return tag && HTML_MARKUP_TAGS.has(tag) ? "html" : "xml";
}

function outputSourceHtml(text: string): string {
  const value = text.replace(/\n$/, "");
  const language = markupLanguage(value);
  return `<pre class="output-source" data-output-lang="${language}"><code>${escapeHtml(
    value,
  )}</code></pre>\n`;
}

function jsonSourceHtml(text: string): string {
  const source = text.trim();
  const formatted = formatJsonSource(source);
  const display = formatted.length <= FORMATTED_LIMIT ? formatted : source;
  return `<pre data-copy-whole-message="true"><code class="language-json">${escapeHtml(
    display,
  )}</code></pre>\n`;
}

interface PayloadToken {
  token: string;
  stub: PayloadStub;
}

function insertPayloadStubs(root: ParentNode, tokens: PayloadToken[]): void {
  for (const { token, stub } of tokens) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      const value = node.textContent ?? "";
      const index = value.indexOf(token);
      if (index >= 0) {
        const parent = node.parentElement;
        if (!parent) break;
        if (parent.textContent?.trim() === token) {
          const template = document.createElement("template");
          template.innerHTML = payloadStubHtml(stub);
          const element = template.content.firstElementChild;
          if (element) parent.replaceWith(element);
        } else {
          node.textContent =
            value.slice(0, index) + "…" + value.slice(index + token.length);
          const block =
            parent.closest("p, li, td, th, blockquote, h1, h2, h3, h4, h5, h6") ??
            parent;
          const template = document.createElement("template");
          template.innerHTML = payloadStubHtml(stub);
          const element = template.content.firstElementChild;
          if (element) block.after(element);
        }
        break;
      }
      node = walker.nextNode();
    }
  }
}

interface WrapperBlock {
  token: string;
  raw: string;
  language: "html" | "xml";
}

/**
 * A paired wrapper can contain blank lines, lists, and code spans. Marked ends
 * its HTML block at the first blank line, which used to split the wrapper into
 * a tool-output fragment followed by rendered Markdown. Extract the whole pair
 * before parsing so the wrapper stays one evidence block and the prose around
 * it still renders.
 */
export function extractWrapperBlocks(text: string): {
  text: string;
  blocks: WrapperBlock[];
} {
  if (
    !/<(untrusted_tool_result|tool_call|oktoso-relay|oktoso-relay-reply|user-relay-request)\b/i.test(
      text,
    )
  ) {
    return { text, blocks: [] };
  }
  const fences = fenceSpans(text);
  const pattern =
    /<(untrusted_tool_result|tool_call|oktoso-relay|oktoso-relay-reply|user-relay-request)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
  const blocks: WrapperBlock[] = [];
  let output = "";
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    const index = match.index;
    const lineStart = text.lastIndexOf("\n", index - 1) + 1;
    const prefix = text.slice(lineStart, index);
    // A real envelope starts a block. An inline code example, a quote marker,
    // or an indented code sample must stay Markdown.
    if (!/^[ \t]{0,3}$/.test(prefix)) continue;
    if (fences.some((fence) => index >= fence.start && index < fence.end)) {
      continue;
    }
    const raw = match[0];
    const token = `OKTOSO-WRAPPER-${blocks.length}`;
    output += `${text.slice(cursor, index)}\n\n${token}\n\n`;
    cursor = index + raw.length;
    blocks.push({ token, raw, language: markupLanguage(raw) });
  }
  if (blocks.length === 0) return { text, blocks: [] };
  output += text.slice(cursor);
  return { text: output, blocks };
}

function insertWrapperBlocks(
  root: ParentNode,
  blocks: WrapperBlock[],
): void {
  for (const { token, raw, language } of blocks) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      const value = node.textContent ?? "";
      const index = value.indexOf(token);
      if (index >= 0) {
        const parent = node.parentElement;
        if (!parent) break;
        const pre = document.createElement("pre");
        pre.className = "output-source";
        pre.setAttribute("data-output-lang", language);
        const code = document.createElement("code");
        code.textContent = raw;
        pre.append(code);
        if (parent.textContent?.trim() === token) {
          parent.replaceWith(pre);
        } else {
          node.textContent =
            value.slice(0, index) + value.slice(index + token.length);
          const block =
            parent.closest(
              "p, li, td, th, blockquote, h1, h2, h3, h4, h5, h6",
            ) ?? parent;
          block.after(pre);
        }
        break;
      }
      node = walker.nextNode();
    }
  }
}

function markupRenderer(): Renderer {
  const renderer = new Renderer();
  renderer.html = ({ text, block }) => {
    if (!block) return escapeHtml(text);
    if (/^<!--/.test(text.trim())) return "";
    return outputSourceHtml(text);
  };
  return renderer;
}

export interface MarkdownOptions {
  /**
   * Shift heading levels down. The transcript keeps one page `h1`, so an
   * embedded document preview starts at `h2`.
   */
  headingOffset?: number;
}

/** A session-relative path, not a URL, a data URI, or an absolute path. */
function isRelativeMediaPath(value: string | undefined): value is string {
  if (!value) return false;
  const raw = value.trim();
  return (
    raw.length > 0 &&
    !/^[a-z][a-z0-9+.-]*:/i.test(raw) &&
    !raw.startsWith("//") &&
    !raw.startsWith("/")
  );
}

interface MediaCandidate {
  kind: "img" | "video" | "audio";
  src: string;
  alt?: string;
}

function attrValue(attributes: string, name: string): string | undefined {
  const match = new RegExp(
    `\\b${name}\\s*=\\s*["']([^"']*)["']`,
    "i",
  ).exec(attributes);
  return match?.[1];
}

/** Only paths the session file route can resolve; no remote or data media. */
function isSafeMediaSource(
  src: string,
  context: ResourceContext | undefined,
): boolean {
  const value = src.trim();
  if (!value) return false;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith("//")) return false;
  return Boolean(resolveSessionResource(value, context ?? {}, "link").sessionPath);
}

function mediaCandidates(
  raw: string,
  context: ResourceContext | undefined,
): MediaCandidate[] {
  const found: MediaCandidate[] = [];
  const seen = new Set<string>();
  const add = (kind: MediaCandidate["kind"], src: string, alt?: string) => {
    if (found.length >= 4 || !isSafeMediaSource(src, context)) return;
    const key = `${kind}:${src}`;
    if (seen.has(key)) return;
    seen.add(key);
    found.push({ kind, src, ...(alt ? { alt } : {}) });
  };

  for (const match of raw.matchAll(/<img\b([^>]*)>/gi)) {
    const src = attrValue(match[1] ?? "", "src");
    if (src) add("img", src, attrValue(match[1] ?? "", "alt"));
  }

  for (const match of raw.matchAll(/<(video|audio)\b([^>]*)>/gi)) {
    const kind = (match[1] ?? "").toLowerCase() as "video" | "audio";
    const src = attrValue(match[2] ?? "", "src");
    if (src) {
      add(kind, src);
      continue;
    }
    const rest = raw.slice((match.index ?? 0) + match[0].length);
    const end = rest.search(new RegExp(`</${kind}\\s*>`, "i"));
    const scope = end >= 0 ? rest.slice(0, end) : rest;
    const source = /<source\b([^>]*)>/i.exec(scope);
    const sourceSrc = source ? attrValue(source[1] ?? "", "src") : undefined;
    if (sourceSrc) add(kind, sourceSrc);
  }

  return found;
}

/**
 * Marked treats an unknown wrapper such as `<untrusted_tool_result>` as inline
 * HTML inside a paragraph. After escaping it, the paragraph is markup text;
 * promote it to the same output block a block-level tag would get.
 */
function promoteMarkupParagraphs(root: DocumentFragment): void {
  for (const paragraph of [...root.querySelectorAll("p")]) {
    // Do not promote prose that merely contains inline code or formatting; a
    // single `<div>` in backticks is an example, not tool output.
    if (paragraph.querySelector("code, pre, a, strong, em, img")) continue;
    const text = paragraph.textContent ?? "";
    if (!isMarkupDominant(text)) continue;
    const pre = document.createElement("pre");
    pre.className = "output-source";
    pre.setAttribute("data-output-lang", markupLanguage(text));
    const code = document.createElement("code");
    code.textContent = text;
    pre.append(code);
    paragraph.replaceWith(pre);
  }
}

function decorateOutputBlock(
  pre: HTMLPreElement,
  context: ResourceContext | undefined,
): void {
  const code = pre.querySelector("code");
  const raw = code?.textContent ?? pre.textContent ?? "";
  const language = pre.getAttribute("data-output-lang") ?? markupLanguage(raw);
  const wrapper = document.createElement("div");
  wrapper.className = "output-block";

  const head = document.createElement("div");
  head.className = "output-head";
  const label = document.createElement("span");
  label.className = "output-label";
  const firstTag = /^\s*<([a-z][\w:.-]*)/i.exec(raw)?.[1]?.toLowerCase();
  label.textContent =
    firstTag === "oktoso-relay-reply"
      ? "Relay reply"
      : firstTag === "oktoso-relay" || firstTag === "user-relay-request"
        ? "Relay request"
        : firstTag === "module"
          ? "Module"
          : firstTag === "cell"
            ? "Cell"
            : "Tool output";
  const languageLabel = document.createElement("span");
  languageLabel.className = "output-lang";
  languageLabel.textContent = `· ${language}`;
  head.append(label, languageLabel);

  const candidates = mediaCandidates(raw, context);
  let media: HTMLElement | undefined;
  if (candidates.length > 0) {
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "output-media-toggle";
    toggle.dataset.mediaToggle = "";
    toggle.textContent = "Hide media";
    head.append(toggle);

    media = document.createElement("figure");
    media.className = "output-media";
    for (const candidate of candidates) {
      const element = document.createElement(candidate.kind);
      if (candidate.kind === "img") {
        element.setAttribute("alt", candidate.alt?.trim() || "Tool output");
      }
      element.setAttribute("src", candidate.src);
      media.append(element);
    }
  }

  const copy = document.createElement("button");
  copy.type = "button";
  copy.className = "output-copy";
  copy.dataset.codeCopy = "";
  copy.setAttribute("aria-label", `Copy ${language} output`);
  copy.textContent = "Copy";
  const status = document.createElement("span");
  status.className = "sr-only";
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  status.dataset.codeStatus = "";
  head.append(copy, status);

  pre.before(wrapper);
  wrapper.append(head);
  if (media) wrapper.append(media);
  pre.classList.remove("output-source");
  pre.classList.add("output-body");
  pre.removeAttribute("data-output-lang");
  wrapper.append(pre);
}

/**
 * Split a message into stable top-level Markdown blocks for incremental
 * streaming renders. Returns undefined when the message needs whole-message
 * handling (payload stubs, JSON/markup fences, wrappers, references, or HTML)
 * so callers fall back to rendering the complete text in one pass.
 */
export function splitMarkdownBlocks(text: string): string[] | undefined {
  if (!text) return undefined;
  const plan = planPayload(text);
  if (plan.whole || plan.runs.length > 0 || plan.json) return undefined;
  if (extractWrapperBlocks(text).blocks.length > 0) return undefined;
  if (isMarkupDominant(text)) return undefined;
  if (/\[\^[^\]]+\]/.test(text)) return undefined;

  const tokens = marked.lexer(text);
  const blocks: string[] = [];
  for (const token of tokens) {
    if (token.type === "def" || token.type === "html") return undefined;
    if (token.type === "space") continue;
    const raw = token.raw;
    if (!raw.trim()) continue;
    blocks.push(raw);
  }
  return blocks.length > 1 ? blocks : undefined;
}

export function renderMarkdown(
  text: string,
  context?: ResourceContext,
  options: MarkdownOptions = {},
): string {
  const plan = planPayload(text);
  if (plan.whole) {
    // App-controlled markup only: sizes, language labels, and offsets.
    return payloadStubHtml(plan.whole);
  }

  let markedText = text;
  let wrappers: WrapperBlock[] = [];
  if (plan.runs.length === 0) {
    const extracted = extractWrapperBlocks(text);
    if (extracted.blocks.length > 0) {
      markedText = extracted.text;
      wrappers = extracted.blocks;
    }
  } else if (extractWrapperBlocks(text).blocks.length > 0) {
    // A payload run and a paired wrapper in one message would shift each
    // other's offsets. Keep the raw message in one stub instead of splitting
    // the envelope.
    return payloadStubHtml({
      start: 0,
      end: text.length,
      kind: "message",
      title: "Message",
      lines: lineCount(text),
      bytes: text.length,
    });
  }

  const markup = isMarkupDominant(markedText);
  if (markup && plan.runs.length > 0) {
    // Detected markup is evidence; never edit inside it. Stub the whole message.
    return payloadStubHtml({
      start: 0,
      end: text.length,
      kind: "message",
      title: "Message",
      lines: lineCount(text),
      bytes: text.length,
    });
  }
  const tokens: PayloadToken[] = [];
  if (plan.runs.length > 0) {
    let cursor = 0;
    let replaced = "";
    plan.runs.forEach((run, index) => {
      const token = `OKTOSO-PAYLOAD-${index}`;
      const replaceStart = run.replaceStart ?? run.start;
      const replaceEnd = run.replaceEnd ?? run.end;
      replaced += text.slice(cursor, replaceStart) + token;
      cursor = replaceEnd;
      tokens.push({ token, stub: run });
    });
    markedText = replaced + text.slice(cursor);
  }

  const html = plan.json
    ? jsonSourceHtml(text)
    : markup
      ? outputSourceHtml(markedText)
      : (marked.parse(markedText, {
          async: false,
          renderer: markupRenderer(),
        }) as string);
  const sanitized = DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["style", "script", "iframe", "object", "embed", "form", "input", "button"],
    ADD_ATTR: ["data-output-lang"],
  });

  if (typeof document === "undefined") return sanitized;

  const template = document.createElement("template");
  template.innerHTML = sanitized;

  const offset = options.headingOffset ?? 0;
  if (offset > 0) {
    const headings = [
      ...template.content.querySelectorAll("h1, h2, h3, h4, h5"),
    ];
    for (const heading of headings) {
      const level = Number(heading.tagName.slice(1));
      const replacement = document.createElement(
        `h${Math.min(6, level + offset)}`,
      );
      replacement.innerHTML = heading.innerHTML;
      for (const attribute of heading.attributes) {
        replacement.setAttribute(attribute.name, attribute.value);
      }
      heading.replaceWith(replacement);
    }
  }

  if (wrappers.length > 0) insertWrapperBlocks(template.content, wrappers);
  promoteMarkupParagraphs(template.content);

  // Detected markup becomes a quiet output block; code fences the model wrote
  // keep the bordered block below. Both controls are added after sanitization
  // so the sanitizer never sees a control it would strip.
  const outputBlocks = [
    ...template.content.querySelectorAll<HTMLPreElement>("pre.output-source"),
  ];
  for (const pre of outputBlocks) {
    decorateOutputBlock(pre, context);
  }

  // Every fenced block gets a quiet header with its language and a Copy action.
  const codeBlocks = [...template.content.querySelectorAll("pre")];
  for (const pre of codeBlocks) {
    if (pre.classList.contains("output-body")) continue;
    const code = pre.querySelector("code");
    if (!code) continue;
    const language = [...code.classList]
      .find((name) => name.startsWith("language-"))
      ?.slice("language-".length);
    const wrapper = document.createElement("div");
    wrapper.className = "code-block";
    const head = document.createElement("div");
    head.className = "code-block-head";
    if (language) {
      const label = document.createElement("span");
      label.className = "code-block-lang";
      label.textContent = language;
      head.append(label);
    }
    const button = document.createElement("button");
    button.type = "button";
    button.className = "code-block-copy message-action";
    button.dataset.codeCopy = "";
    const wholeMessage = pre.hasAttribute("data-copy-whole-message");
    button.setAttribute(
      "aria-label",
      wholeMessage
        ? "Copy raw JSON"
        : language
          ? `Copy ${language} code`
          : "Copy code",
    );
    button.dataset.copyLabel = wholeMessage ? "Copy raw" : "Copy";
    button.textContent = button.dataset.copyLabel;
    const status = document.createElement("span");
    status.className = "sr-only";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    status.dataset.codeStatus = "";
    head.append(button, status);
    pre.before(wrapper);
    wrapper.append(head, pre);
  }

  // Mermaid fences become a source block plus an empty diagram target. The
  // client renders the SVG after markdown is in the document and keeps the
  // source visible when parsing fails.
  const mermaidFences = [
    ...template.content.querySelectorAll<HTMLElement>(
      "pre > code.language-mermaid, pre > code.language-mmd",
    ),
  ];
  for (const code of mermaidFences) {
    const pre = code.parentElement;
    if (!pre || pre.tagName !== "PRE") continue;
    const source = pre.closest(".code-block") ?? pre;
    const block = document.createElement("div");
    block.className = "mermaid-block";
    const diagram = document.createElement("div");
    diagram.className = "mermaid-diagram";
    const foot = document.createElement("div");
    foot.className = "mermaid-foot";
    const expand = document.createElement("button");
    expand.type = "button";
    expand.className = "mermaid-expand";
    expand.dataset.mermaidExpand = "";
    expand.setAttribute("aria-label", "Expand diagram");
    expand.textContent = "Expand";
    foot.append(expand);
    pre.classList.add("mermaid-source");
    if (source !== pre) source.classList.add("mermaid-source-block");
    source.before(block);
    block.append(diagram, foot, source);
  }

  // A table scrolls sideways instead of squeezing every column into the reading
  // measure. The scroll region is focusable for keyboard readers, and a wide
  // table can open full-screen where the viewer can pan and zoom it.
  if (tokens.length > 0) insertPayloadStubs(template.content, tokens);

  const tables = [...template.content.querySelectorAll("table")];
  for (const table of tables) {
    const block = document.createElement("div");
    block.className = "table-block";
    const scroller = document.createElement("div");
    scroller.className = "table-scroll";
    scroller.tabIndex = 0;
    scroller.setAttribute("role", "region");
    scroller.setAttribute("aria-label", "Table");
    const foot = document.createElement("div");
    foot.className = "table-foot";
    const hint = document.createElement("span");
    hint.className = "table-hint";
    hint.textContent = "Scroll to see all columns";
    const expand = document.createElement("button");
    expand.type = "button";
    expand.className = "table-expand";
    expand.dataset.tableExpand = "";
    expand.setAttribute("aria-label", "Expand table");
    expand.textContent = "Expand";
    foot.append(hint, expand);
    table.before(block);
    block.append(scroller, foot);
    scroller.append(table);
  }

  if (context?.fileRead && context.sessionRef) {
    const mentions = [...template.content.querySelectorAll("code")];
    for (const code of mentions) {
      if (code.closest("pre")) continue;
      const path = previewableFilePath(
        code.textContent ?? undefined,
        context.directory,
        context.previewRoots,
        context.artifactPaths,
      );
      if (!path) continue;

      const link = document.createElement("a");
      link.className = "file-mention";
      link.setAttribute("href", sessionPreviewHref(context.sessionRef, path));
      link.dataset.filePath = path;
      link.setAttribute("aria-label", `Preview ${path}`);
      code.replaceWith(link);
      link.appendChild(code);
    }
  }

  for (const anchor of template.content.querySelectorAll("a")) {
    if (anchor.classList.contains("file-mention")) continue;
    const resolved = resolveSessionResource(
      anchor.getAttribute("href") ?? undefined,
      context ?? {},
      "link",
    );
    if (resolved.sessionPath && context?.sessionRef) {
      const previewPath = previewableFilePath(
        resolved.sessionPath,
        context.directory,
        context.previewRoots,
        context.artifactPaths,
      );
      anchor.setAttribute("href", previewPath ? sessionPreviewHref(context.sessionRef, previewPath) : "#");
      anchor.setAttribute("data-session-path", resolved.sessionPath);
      anchor.setAttribute(
        "data-session-name",
        anchor.textContent?.trim() || "file",
      );
      anchor.removeAttribute("target");
      anchor.removeAttribute("rel");
      continue;
    }
    if (!resolved.url) {
      anchor.removeAttribute("href");
      anchor.removeAttribute("target");
      anchor.removeAttribute("rel");
      continue;
    }

    if (resolved.attachment && context?.providerID) {
      anchor.setAttribute("href", attachmentProxyPath(context.providerID, resolved.url));
      anchor.setAttribute("data-attachment-url", resolved.url);
      anchor.setAttribute(
        "data-attachment-name",
        anchor.textContent?.trim() || "attachment",
      );
      anchor.removeAttribute("target");
      anchor.removeAttribute("rel");
      continue;
    }

    anchor.setAttribute("href", resolved.url);
    if (resolved.url.startsWith("http:") || resolved.url.startsWith("https:")) {
      anchor.setAttribute("target", "_blank");
      anchor.setAttribute("rel", "noopener noreferrer");
    } else {
      anchor.removeAttribute("target");
      anchor.removeAttribute("rel");
    }
  }

  for (const media of template.content.querySelectorAll("video, audio")) {
    const raw = media.getAttribute("src") ?? undefined;
    const resolved = resolveSessionResource(raw, context ?? {}, "link");
    if (resolved.sessionPath) {
      media.removeAttribute("src");
      media.setAttribute("data-preview-path", resolved.sessionPath);
    } else if (isRelativeMediaPath(raw)) {
      // A media element cannot carry the bearer token. Keep the session path
      // and let the component swap in a short-lived preview ticket, which the
      // preview route serves with byte ranges.
      media.removeAttribute("src");
      media.setAttribute("data-preview-path", raw);
    } else if (!resolved.url) {
      // A <source> child may carry the URL; the source pass fills it.
      media.removeAttribute("src");
    } else {
      media.setAttribute(
        "src",
        resolved.attachment && context?.providerID
          ? attachmentProxyPath(context.providerID, resolved.url)
          : resolved.url,
      );
    }
    media.removeAttribute("autoplay");
    media.removeAttribute("loop");
    media.setAttribute("controls", "");
    media.setAttribute("preload", "metadata");
    media.setAttribute("playsinline", "");
  }

  for (const source of template.content.querySelectorAll("source")) {
    const raw = source.getAttribute("src") ?? undefined;
    const resolved = resolveSessionResource(raw, context ?? {}, "link");
    if (resolved.sessionPath) {
      source.removeAttribute("src");
      source.setAttribute("data-preview-path", resolved.sessionPath);
    } else if (isRelativeMediaPath(raw)) {
      source.removeAttribute("src");
      source.setAttribute("data-preview-path", raw);
    } else if (resolved.url) {
      source.setAttribute(
        "src",
        resolved.attachment && context?.providerID
          ? attachmentProxyPath(context.providerID, resolved.url)
          : resolved.url,
      );
    }
  }

  for (const image of template.content.querySelectorAll("img")) {
    const resolved = resolveSessionResource(
      image.getAttribute("src") ?? undefined,
      context ?? {},
      "image",
    );
    if (resolved.sessionPath) {
      image.setAttribute("data-session-path", resolved.sessionPath);
      image.setAttribute("src", TRANSPARENT_PIXEL);
    } else if (!resolved.url) {
      const fallback = document.createElement("span");
      fallback.className = "message-image-missing";
      fallback.textContent = image.getAttribute("alt")?.trim() || "Image unavailable";
      image.replaceWith(fallback);
      continue;
    } else if (resolved.attachment) {
      image.setAttribute("data-attachment-url", resolved.url);
      image.setAttribute("src", TRANSPARENT_PIXEL);
    } else {
      image.setAttribute("src", resolved.url);
    }
    image.setAttribute("loading", "lazy");
    image.setAttribute("decoding", "async");
    if (!image.closest("a") && !image.closest("button")) {
      image.classList.add("media-openable");
      image.setAttribute("tabindex", "0");
      image.setAttribute("role", "button");
      image.setAttribute(
        "aria-label",
        `Open ${image.getAttribute("alt")?.trim() || "image"} full screen`,
      );
    }
  }

  return template.innerHTML;
}
