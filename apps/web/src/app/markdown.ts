import DOMPurify from "dompurify";
import { marked, Renderer } from "marked";
import {
  attachmentProxyPath,
  previewableFilePath,
  resolveSessionResource,
  type ResourceContext,
} from "./urls";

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
  label.textContent = "Tool output";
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

export function renderMarkdown(
  text: string,
  context?: ResourceContext,
  options: MarkdownOptions = {},
): string {
  const html = isMarkupDominant(text)
    ? outputSourceHtml(text)
    : (marked.parse(text, {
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
    button.setAttribute(
      "aria-label",
      language ? `Copy ${language} code` : "Copy code",
    );
    button.textContent = "Copy";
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
    const hint = document.createElement("div");
    hint.className = "mermaid-hint";
    hint.textContent = "Scroll to see the full diagram";
    pre.classList.add("mermaid-source");
    if (source !== pre) source.classList.add("mermaid-source-block");
    source.before(block);
    block.append(diagram, hint, source);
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

      const button = document.createElement("button");
      button.type = "button";
      button.className = "file-mention";
      button.dataset.filePath = path;
      button.setAttribute("aria-label", `Preview ${path}`);
      code.replaceWith(button);
      button.appendChild(code);
    }
  }

  for (const anchor of template.content.querySelectorAll("a")) {    const resolved = resolveSessionResource(
      anchor.getAttribute("href") ?? undefined,
      context ?? {},
      "link",
    );
    if (resolved.sessionPath && context?.sessionRef) {
      anchor.setAttribute("href", "#");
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
  }

  return template.innerHTML;
}
