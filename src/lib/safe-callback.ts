const PROBE_ORIGIN = "http://callback.invalid";
const MAX_LENGTH = 2048;
const MAX_DECODE_ROUNDS = 3;

// C0 controls, DEL, C1 controls, line/paragraph separators. Browsers strip
// tab/CR/LF inside URLs, so `/<tab>/x` would otherwise collapse to `//x`.
const FORBIDDEN = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\\]/;

function isUnsafeForm(value: string): boolean {
  return FORBIDDEN.test(value) || !value.startsWith("/") || value.startsWith("//");
}

/**
 * Returns `input` only when it is a same-origin relative path, else `/`.
 * Guards the post-sign-in redirect against open redirects: `//x`, `/\x`,
 * `/%5Cx`, absolute URLs, `javascript:` and tab/newline tricks all fall back.
 * The value is checked raw and after up to three percent-decoding rounds, so
 * single and double encodings of a backslash or slash are caught too.
 */
export function safeCallbackPath(input: string | null | undefined): string {
  if (typeof input !== "string" || input.length === 0 || input.length > MAX_LENGTH) return "/";

  let current = input;
  for (let round = 0; round <= MAX_DECODE_ROUNDS; round += 1) {
    if (isUnsafeForm(current)) return "/";
    let decoded: string;
    try {
      decoded = decodeURIComponent(current);
    } catch {
      return "/";
    }
    if (decoded === current) break;
    current = decoded;
  }

  try {
    if (new URL(input, PROBE_ORIGIN).origin !== PROBE_ORIGIN) return "/";
  } catch {
    return "/";
  }
  return input;
}
