/**
 * Drizzle wraps driver failures in an error whose `message` is
 * "Failed query: <sql>\nparams: <values>", so logging the object (or its
 * message) leaks password hashes, emails and tokens into the logs. Reduce any
 * thrown value to name, driver code and a short message that never carries
 * query text or parameters.
 */
const MAX_MESSAGE = 120;

function codeOf(error: unknown): string | undefined {
  const seen = new Set<unknown>();
  let current: unknown = error;
  // Drizzle puts the driver error (with the SQLSTATE `code`) on `cause`.
  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string" || typeof code === "number") return String(code);
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return "name=NonError";
  const parts = [`name=${error.name}`];
  const code = codeOf(error);
  if (code) parts.push(`code=${code}`);
  const firstLine = error.message.split("\n", 1)[0] ?? "";
  // The wrapper's first line is the SQL text itself; the driver's own message
  // (on `cause`) is the diagnostic one.
  const source = /^Failed query/i.test(firstLine)
    ? error.cause instanceof Error
      ? (error.cause.message.split("\n", 1)[0] ?? "")
      : ""
    : firstLine;
  if (source) parts.push(`message=${source.slice(0, MAX_MESSAGE)}`);
  return parts.join(" ");
}
