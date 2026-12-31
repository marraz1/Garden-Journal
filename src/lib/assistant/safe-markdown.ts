/**
 * Turns a model reply into a small, closed tree the UI can render safely (AI-13, R7.2/R7.3).
 *
 * Model text is untrusted: it can be shaped by a prompt injection hidden in garden notes. So this
 * parser never produces HTML. It emits plain data (text, bold, italic, code, link) and the
 * renderer (`message-text.tsx`) turns that into React elements, which escape every string.
 * Anything the parser does not understand stays literal text. There is deliberately no node for
 * raw HTML or for an image: `![alt](url)` becomes its alt text (plus a link when the address is
 * safe), so a reply can never make the browser fetch a remote address by itself, which is the
 * way a reply could otherwise smuggle data out.
 *
 * Supported: paragraphs, `#` headings (shown as bold lines), ordered and unordered lists, fenced
 * code, **bold**, *italic*, `code`, [text](url), and bare https:// addresses.
 *
 * Cost is bounded: input over `MAX_FORMATTED_LENGTH` is cut off for formatting purposes (the rest
 * is plain text), nesting is capped, and a delimiter with no closer is remembered so it is not
 * searched for again.
 */

export type SafeLink = { kind: "external" | "internal"; href: string };

export type Inline =
  | { type: "text"; text: string }
  | { type: "strong"; children: Inline[] }
  | { type: "em"; children: Inline[] }
  | { type: "code"; text: string }
  | { type: "link"; link: SafeLink; children: Inline[] }
  | { type: "br" };

export type Block =
  | { type: "paragraph"; children: Inline[] }
  | { type: "heading"; children: Inline[] }
  | { type: "list"; ordered: boolean; start: number; items: Inline[][] }
  | { type: "code"; text: string };

/** Beyond this many characters the remainder is shown as plain text, never parsed. */
export const MAX_FORMATTED_LENGTH = 30_000;
const MAX_DEPTH = 4;
const MAX_URL_LENGTH = 2_000;

const DUMMY_ORIGIN = "https://app.invalid";
// Whitespace, ASCII/C1 controls, and the invisible/bidi characters a link could hide behind.
const UNSAFE_URL_CHARS =
  /[\s\u0000-\u001f\u007f-\u009f\\\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/;

/**
 * Decides whether an address may become a clickable link. Only absolute `https:` addresses and
 * in-app paths qualify; everything else (javascript:, data:, http:, mailto:, `//host`, anything
 * with whitespace/control characters that browsers strip while parsing a scheme) returns null
 * and the caller shows the text unlinked.
 */
export function classifyHref(raw: string): SafeLink | null {
  if (raw.length === 0 || raw.length > MAX_URL_LENGTH || UNSAFE_URL_CHARS.test(raw)) return null;

  if (raw.startsWith("/")) {
    // `//host` and `/\host` are protocol-relative; the character check already removed `\`.
    if (raw.startsWith("//")) return null;
    let url: URL;
    try {
      url = new URL(raw, DUMMY_ORIGIN);
    } catch {
      return null;
    }
    if (url.origin !== DUMMY_ORIGIN) return null;
    // API routes are not pages; a reply has no business sending the user there.
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return null;
    return { kind: "internal", href: raw };
  }

  if (!/^https:\/\/[^/?#]/i.test(raw)) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  // Credentials in the address (`https://google.com@evil.com`) are a classic disguise.
  if (url.protocol !== "https:" || url.hostname === "" || url.username || url.password) {
    return null;
  }
  return { kind: "external", href: url.href };
}

const isAlnum = (c: string | undefined) => c !== undefined && /[\p{L}\p{N}]/u.test(c);
const isSpace = (c: string | undefined) => c === undefined || /\s/.test(c);

/** `indexOf` that remembers a miss: if nothing was found from `from`, nothing is found later either. */
class Finder {
  private missFrom = new Map<string, number>();
  constructor(private readonly s: string) {}
  find(needle: string, from: number): number {
    const miss = this.missFrom.get(needle);
    if (miss !== undefined && from >= miss) return -1;
    const at = this.s.indexOf(needle, from);
    if (at === -1) this.missFrom.set(needle, miss === undefined ? from : Math.min(miss, from));
    return at;
  }
}

type InlineOptions = { depth: number; allowLinks: boolean };

function pushText(out: Inline[], text: string) {
  if (!text) return;
  const last = out[out.length - 1];
  if (last?.type === "text") last.text += text;
  else out.push({ type: "text", text });
}

/** Splits an inline `(url "title")` body into the address, or null when it is not that shape. */
function linkTarget(body: string): string | null {
  const trimmed = body.trim();
  const space = trimmed.search(/\s/);
  if (space === -1) return trimmed;
  const rest = trimmed.slice(space).trim();
  return /^"[^"]*"$/.test(rest) ? trimmed.slice(0, space) : null;
}

function parseInline(s: string, opts: InlineOptions): Inline[] {
  const out: Inline[] = [];
  const finder = new Finder(s);
  const noCloserFrom = new Map<string, number>();
  let i = 0;
  let textStart = 0;

  const flush = (end: number) => pushText(out, s.slice(textStart, end));
  const accept = (from: number, to: number, node: Inline | Inline[]) => {
    flush(from);
    if (Array.isArray(node)) out.push(...node);
    else out.push(node);
    i = to;
    textStart = to;
  };
  const nested = (text: string, extra: Partial<InlineOptions> = {}) =>
    parseInline(text, { ...opts, depth: opts.depth + 1, ...extra });
  const canNest = opts.depth < MAX_DEPTH;

  while (i < s.length) {
    const c = s[i];

    if (c === "\\" && i + 1 < s.length && /[\\`*_[\]()!#<>~.+-]/.test(s[i + 1])) {
      flush(i);
      pushText(out, s[i + 1]);
      i += 2;
      textStart = i;
      continue;
    }

    if (c === "`") {
      let run = 1;
      while (s[i + run] === "`") run++;
      const ticks = "`".repeat(run);
      const close = finder.find(ticks, i + run);
      if (close > i + run) {
        accept(i, close + run, { type: "code", text: s.slice(i + run, close).trim() || " " });
        continue;
      }
      i += run;
      continue;
    }

    if ((c === "*" || c === "_") && canNest) {
      const double = s[i + 1] === c;
      const mark = double ? c + c : c;
      const after = s[i + mark.length];
      const before = s[i - 1];
      const opens = !isSpace(after) && (c === "*" || !isAlnum(before));
      if (opens) {
        const start = i + mark.length;
        let from = start;
        let close = -1;
        // Closer validity depends only on the closer, so one failed scan rules out later openers.
        const known = noCloserFrom.get(mark);
        while (
          !(known !== undefined && start >= known) &&
          (close = finder.find(mark, from)) !== -1
        ) {
          const prev = s[close - 1];
          const next = s[close + mark.length];
          const valid =
            close > i + mark.length &&
            !isSpace(prev) &&
            (c === "*" || !isAlnum(next)) &&
            // `*a**b*`: a single mark must not swallow half of a double one.
            (double || (s[close - 1] !== c && s[close + 1] !== c));
          if (valid) break;
          from = close + 1;
        }
        if (close === -1) noCloserFrom.set(mark, Math.min(known ?? start, start));
        else {
          const inner = nested(s.slice(i + mark.length, close));
          accept(i, close + mark.length, { type: double ? "strong" : "em", children: inner });
          continue;
        }
      }
      i += mark.length;
      continue;
    }

    const isImage = c === "!" && s[i + 1] === "[";
    if ((c === "[" || isImage) && canNest) {
      const open = isImage ? i + 1 : i;
      const mid = finder.find("](", open + 1);
      const end = mid === -1 ? -1 : finder.find(")", mid + 2);
      if (mid !== -1 && end !== -1) {
        const label = s.slice(open + 1, mid);
        const target = linkTarget(s.slice(mid + 2, end));
        const link = target === null ? null : classifyHref(target);
        if (target !== null && !label.includes("[")) {
          if (isImage) {
            // Never an <img>. Show the alt text; keep a link only if the address is safe.
            const alt = label.trim() || (link ? target : "");
            const inner: Inline[] = alt ? [{ type: "text", text: alt }] : [];
            accept(
              i,
              end + 1,
              link && opts.allowLinks && inner.length
                ? { type: "link", link, children: inner }
                : inner,
            );
            continue;
          }
          if (link && opts.allowLinks) {
            accept(i, end + 1, {
              type: "link",
              link,
              children: nested(label, { allowLinks: false }),
            });
            continue;
          }
          // Unsafe or unusable address: show the label and the raw address as inert text.
          accept(i, end + 1, [...nested(label), { type: "text", text: ` (${target})` }]);
          continue;
        }
      }
      i += 1;
      continue;
    }

    if ((c === "h" || c === "H") && opts.allowLinks && /^https:\/\//i.test(s.slice(i, i + 8))) {
      const before = s[i - 1];
      if (!isAlnum(before)) {
        // Scan at most one character past the length limit: a longer token can never be a link,
        // and an unbounded scan from every "https://" start is quadratic.
        const limit = Math.min(s.length, i + MAX_URL_LENGTH + 1);
        let end = i;
        while (end < limit && !/[\s<>"]/.test(s[end])) end++;
        if (end - i > MAX_URL_LENGTH) {
          // Over-long token: plain text, and do not rescan its tail from every inner start.
          i = end;
          continue;
        }
        // Sentence punctuation after an address is not part of it.
        while (end > i && /[.,;:!?'")\]*_]/.test(s[end - 1])) end--;
        const raw = s.slice(i, end);
        const link = classifyHref(raw);
        if (link) {
          accept(i, end, { type: "link", link, children: [{ type: "text", text: raw }] });
          continue;
        }
      }
    }

    i++;
  }
  flush(s.length);
  return out;
}

/** Inline text with single line breaks kept as `<br>`. */
function inlineWithBreaks(lines: string[]): Inline[] {
  const out: Inline[] = [];
  lines.forEach((line, idx) => {
    if (idx > 0) out.push({ type: "br" });
    out.push(...parseInline(line.trim(), { depth: 0, allowLinks: true }));
  });
  return out;
}

const ITEM = /^ {0,3}(?:([-*+])|(\d{1,9})[.)])[ \t]+(.*)$/;
const FENCE = /^ {0,3}(```+|~~~+)/;
const HEADING = /^ {0,3}#{1,6}[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;

/** Parses a model reply. Total: never throws, whatever the input. */
export function parseReply(input: string): Block[] {
  const head = input.length > MAX_FORMATTED_LENGTH ? input.slice(0, MAX_FORMATTED_LENGTH) : input;
  const tail = input.length > MAX_FORMATTED_LENGTH ? input.slice(MAX_FORMATTED_LENGTH) : "";
  const lines = head.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];

  let para: string[] = [];
  const endParagraph = () => {
    if (para.length) blocks.push({ type: "paragraph", children: inlineWithBreaks(para) });
    para = [];
  };

  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];

    const fence = FENCE.exec(line);
    if (fence) {
      endParagraph();
      const marker = fence[1];
      const body: string[] = [];
      n++;
      // An unclosed fence runs to the end of the reply instead of hiding the rest.
      while (n < lines.length && !lines[n].trimStart().startsWith(marker)) body.push(lines[n++]);
      blocks.push({ type: "code", text: body.join("\n") });
      continue;
    }

    if (line.trim() === "") {
      endParagraph();
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      endParagraph();
      blocks.push({
        type: "heading",
        children: parseInline(heading[1], { depth: 0, allowLinks: true }),
      });
      continue;
    }

    const item = ITEM.exec(line);
    if (item) {
      endParagraph();
      const ordered = item[2] !== undefined;
      const items: string[][] = [[item[3]]];
      const start = ordered ? Number(item[2]) : 1;
      while (n + 1 < lines.length) {
        const next = lines[n + 1];
        const nextItem = ITEM.exec(next);
        if (nextItem) {
          if ((nextItem[2] !== undefined) !== ordered) break;
          items.push([nextItem[3]]);
        } else if (/^[ \t]+\S/.test(next) && !FENCE.test(next)) {
          items[items.length - 1].push(next);
        } else break;
        n++;
      }
      blocks.push({ type: "list", ordered, start, items: items.map(inlineWithBreaks) });
      continue;
    }

    para.push(line);
  }
  endParagraph();

  if (tail.trim()) {
    blocks.push({ type: "paragraph", children: [{ type: "text", text: tail }] });
  }
  return blocks;
}

function inlineToPlain(nodes: Inline[]): string {
  return nodes
    .map((n) =>
      n.type === "text" || n.type === "code"
        ? n.text
        : n.type === "br"
          ? " "
          : inlineToPlain(n.children),
    )
    .join("");
}

/**
 * A reply as plain sentences for the live region (AI-24): no markdown marks, link labels kept,
 * blocks and list items separated by a space so a screen reader does not run them together.
 * Capped, because a live region is not the place to read a very long answer in full.
 */
export function replyToPlainText(input: string, max = 600): string {
  const parts = parseReply(input).flatMap((b) =>
    b.type === "list"
      ? b.items.map((item) => inlineToPlain(item))
      : [b.type === "code" ? b.text : inlineToPlain(b.children)],
  );
  const text = parts
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join(" ");
  return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;
}

export interface ReplyLink {
  label: string;
  link: SafeLink;
}

/** The links of a reply, in order, one row per address (AI-24: they get their own 44px rows). */
export function replyLinks(input: string, max = 5): ReplyLink[] {
  const out: ReplyLink[] = [];
  const seen = new Set<string>();
  const walk = (nodes: Inline[]) => {
    for (const n of nodes) {
      if (n.type === "link") {
        if (!seen.has(n.link.href) && out.length < max) {
          seen.add(n.link.href);
          out.push({ label: inlineToPlain(n.children).trim() || n.link.href, link: n.link });
        }
      } else if (n.type === "strong" || n.type === "em") walk(n.children);
    }
  };
  for (const b of parseReply(input)) {
    if (b.type === "list") b.items.forEach(walk);
    else if (b.type !== "code") walk(b.children);
  }
  return out;
}
