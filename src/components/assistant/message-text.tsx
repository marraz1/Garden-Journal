import { Fragment, useMemo, type ReactNode } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { parseReply, type Block, type Inline } from "@/lib/assistant/safe-markdown";

/**
 * The one place that turns a message's text into screen content.
 *
 * `format="plain"` (the default; the user's own words and fixed app copy) shows the text as is:
 * React escapes it and `whitespace-pre-wrap` keeps line breaks.
 *
 * `format="reply"` (the assistant's words, AI-13) runs the text through `parseReply`, a small
 * parser that yields a closed tree (paragraphs, lists, bold, italic, code, links). It is rendered
 * with React elements only: no `dangerouslySetInnerHTML`, no raw HTML, and no `<img>`, so markup
 * in a reply shows up as visible text and a reply cannot make the browser fetch an address.
 * Links are limited to https and in-app paths (see `classifyHref`); external ones open in a new
 * tab with `rel="noopener noreferrer"`.
 *
 * Long words and addresses wrap (`overflow-wrap: anywhere`) so a message never makes the window
 * scroll sideways at 360 px. Do not render model text anywhere else.
 */
export function MessageText({
  text,
  className,
  format = "plain",
}: {
  text: string;
  className?: string;
  format?: "plain" | "reply";
}) {
  // Parsing is the only costly step; keep it off every re-render (typing, scrolling, history).
  const blocks = useMemo(() => (format === "reply" ? parseReply(text) : null), [format, text]);
  if (blocks === null) {
    return (
      <p className={cn("min-w-0 [overflow-wrap:anywhere] whitespace-pre-wrap", className)}>
        {text}
      </p>
    );
  }
  return (
    <div className={cn("flex min-w-0 flex-col gap-2 [overflow-wrap:anywhere]", className)}>
      {blocks.map((block, i) => (
        <BlockView key={i} block={block} />
      ))}
    </div>
  );
}

/**
 * `py-3.5` pads the inline box by 14px above and below its text, which makes the clickable area about
 * 44px tall without changing the line height or the text flow (padding on an inline box takes no
 * layout space). The areas of links on neighbouring lines can overlap a little; the later link wins.
 */
const LINK_CLASS =
  "rounded-sm py-3.5 text-primary underline underline-offset-2 [overflow-wrap:anywhere] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

/** Concatenated visible text of inline nodes. */
function textOf(nodes: Inline[]): string {
  return nodes
    .map((n) =>
      n.type === "text" || n.type === "code"
        ? n.text
        : n.type === "br"
          ? " "
          : n.type === "link" || n.type === "strong" || n.type === "em"
            ? textOf(n.children)
            : "",
    )
    .join("");
}

/** Host shown next to an external link whose label does not already name it (spoofed labels). */
function hostHint(href: string, label: string): string | null {
  try {
    const host = new URL(href).hostname;
    return label.toLowerCase().includes(host.toLowerCase()) ? null : host;
  } catch {
    return null;
  }
}

function InlineView({ nodes }: { nodes: Inline[] }): ReactNode {
  return nodes.map((node, i) => {
    switch (node.type) {
      case "text":
        return <Fragment key={i}>{node.text}</Fragment>;
      case "br":
        return <br key={i} />;
      case "strong":
        return (
          <strong key={i}>
            <InlineView nodes={node.children} />
          </strong>
        );
      case "em":
        return (
          <em key={i}>
            <InlineView nodes={node.children} />
          </em>
        );
      case "code":
        return (
          <code key={i} className="rounded bg-background/60 px-1 py-0.5 font-mono">
            {node.text}
          </code>
        );
      case "link":
        return node.link.kind === "internal" ? (
          <Link key={i} href={node.link.href} className={LINK_CLASS}>
            <InlineView nodes={node.children} />
          </Link>
        ) : (
          <Fragment key={i}>
            <a
              href={node.link.href}
              target="_blank"
              rel="noopener noreferrer"
              className={LINK_CLASS}
            >
              <InlineView nodes={node.children} />
            </a>
            <ExternalHost href={node.link.href} label={textOf(node.children)} />
          </Fragment>
        );
    }
  });
}

function ExternalHost({ href, label }: { href: string; label: string }) {
  const host = hostHint(href, label);
  return host ? <span>{` (${host})`}</span> : null;
}

function BlockView({ block }: { block: Block }) {
  switch (block.type) {
    case "paragraph":
      return (
        <p>
          <InlineView nodes={block.children} />
        </p>
      );
    case "heading":
      return (
        <p className="font-semibold">
          <InlineView nodes={block.children} />
        </p>
      );
    case "code":
      return (
        <pre className="max-w-full overflow-x-auto rounded bg-background/60 p-2 font-mono [overflow-wrap:anywhere] whitespace-pre-wrap">
          {block.text}
        </pre>
      );
    case "list": {
      const Tag = block.ordered ? "ol" : "ul";
      return (
        <Tag
          className={cn("flex flex-col gap-1 pl-6", block.ordered ? "list-decimal" : "list-disc")}
          start={block.ordered && block.start !== 1 ? block.start : undefined}
        >
          {block.items.map((item, i) => (
            <li key={i}>
              <InlineView nodes={item} />
            </li>
          ))}
        </Tag>
      );
    }
  }
}
