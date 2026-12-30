import { cn } from "@/lib/utils";

/**
 * The one place that turns a message's text into screen content.
 *
 * AI-10 shows the text as plain text: React escapes it, and `whitespace-pre-wrap` keeps the
 * writer's line breaks. Nothing here parses HTML or Markdown and nothing uses
 * `dangerouslySetInnerHTML`, because model output is untrusted.
 *
 * AI-13 (safe rendering) plugs in HERE: replace the body with its sanitising renderer and keep
 * the props. Do not render model text anywhere else.
 *
 * Long words and unbroken strings wrap (`overflow-wrap: anywhere`) so a message never makes the
 * window scroll sideways at 360 px.
 */
export function MessageText({ text, className }: { text: string; className?: string }) {
  return (
    <p className={cn("min-w-0 [overflow-wrap:anywhere] whitespace-pre-wrap", className)}>{text}</p>
  );
}
