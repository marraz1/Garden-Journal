# AI-13: Content-Security-Policy and safe rendering of model replies

- Status: **Decided.**
- Issue: #339 (epic #326). Requirements: `app_requirements/sodo-app-ai-padejejas.en.md` R7.2, R7.3.

## Threat

A model reply (or text injected through garden notes) must not run script, inject markup, or send the user's API key (kept in `localStorage`, readable by any script on the page) to another site, for example through an image address or a link.

## Decision

1. **The real defence is in the renderer, not a header.** `src/lib/assistant/safe-markdown.ts` parses a reply into a closed tree (text, bold, italic, code, link, list); `message-text.tsx` renders it with React elements only. No `dangerouslySetInnerHTML`, no raw HTML, no `<img>`. HTML in a reply is shown as text; an image becomes its alt text (a link only when the address is allowed). Only absolute `https:` addresses and in-app paths become links; external links open in a new tab with `rel="noopener noreferrer"`. No dependency was added.
2. **Headers added (all app routes except `/agent/*`)**, in `src/lib/security-headers.ts`, wired in `next.config.ts`:
   - Enforced `Content-Security-Policy: object-src 'none'; base-uri 'self'`. Safe: the app uses no plugins and no `<base>`.
   - `Content-Security-Policy-Report-Only: img-src 'self' data: blob: https://*.public.blob.vercel-storage.com https://lh3.googleusercontent.com`. Those are exactly the image sources the app uses (own origin and `/_next/image`, local `blob:`/`data:` previews, Vercel Blob photos, Google avatars). Report-only so it can never break a page; violations show in the browser console.
3. **Not added, and why:**
   - `script-src` (the policy that would stop an injected script): Next.js emits inline scripts, so a strict policy needs a per-request nonce. That forces every page to render dynamically per request and changes `src/proxy.ts`, a large cross-cutting change and risk for this story. `'unsafe-inline'` would make the directive worthless. Follow-up.
   - `connect-src`: the model call goes from the browser straight to the provider the user picks (OpenAI-compatible routers, custom base URLs). A fixed allow-list would break user-chosen providers, and Vercel Blob uploads. It cannot be restricted to a list.
   - `frame-ancestors` and `form-action`: unrelated to this story. `form-action` also blocks the redirect from the Google sign-in form post.
   - Enforced `img-src`: not until the report-only policy has been watched through normal use (photos, avatars, plan background images).
4. **`/agent/` is unchanged.** The header rule has a negative lookahead for `/agent` and `/agent/*`; the sandbox-worker policy there is untouched. `npm run agent:check` passes; headers were checked on a dev server: `/agent/` has none of the new headers, `/sign-in` and `/en/sign-in` have both, `sandbox-worker.js` keeps its own policy.

## Consequence

An image or link in a reply cannot exfiltrate the key because the app never creates an element that fetches a reply-supplied address by itself. A click on an external link leaves the app with `noopener noreferrer`, so no `Referer` or `window.opener` is passed. The remaining gap is script injection through some other bug (XSS elsewhere), which only a nonce-based `script-src` would contain.

## Follow-ups

- Nonce-based `script-src` (dynamic rendering cost, `src/proxy.ts`).
- Promote the image policy to enforced once the report-only run is clean.

## Limits worth knowing

- **Formatting cap.** Only the first 30,000 characters of a reply are parsed. The remainder is shown as plain text, unformatted, so a huge reply cannot freeze the page. A single unbroken address longer than 2,000 characters is never a link. Parsing is memoised per message, so history is not re-parsed on every render or keystroke. Repeated-prefix inputs up to the cap (`https://`, `[`, `](`, `**`, backticks and mixes) are covered by timing tests (under 100 ms each).
- **Spoofed link labels.** A label can claim one site while the link goes to another (`[mybank.lt](https://evil.example)`). External links therefore show the real host in parentheses after the label whenever the label does not already contain it. This reduces, but does not remove, the risk: the user still has to read it.
