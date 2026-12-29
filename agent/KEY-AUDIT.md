# Key audit (AW-41, #83)

Question: does a visitor's API key go only to the provider they chose? Audit date 2026-12-29, Windows 10,
Node v24.17.0, Chrome 159.0.8154.113 (headless). Everything here ran offline: a loopback static server and a
loopback stub provider (`127.0.0.1`), the stand-in key `test-not-a-key`, no real key, no live model, no router.

## AC1. Scan of the bundle and every published file

- Script: `scripts/agent-key-scan.mjs` (run with `npm run agent:scan`; also the last step of `npm run agent:check`,
  so CI's `agent` and `verify` jobs run it). It reads every non-binary file (binary = a known binary extension such as png, jpg, woff2, wasm, zip, gz, pdf, or more than 10% NUL bytes in the first 8 kB; a text file with a stray NUL is still scanned; no extension allow-list) under all of `public/` (page bundle, runtime, data, manifest, network,
  bridge), `agent/src`, `agent/tests`, the HOCON and manifest sources, `scripts`, `src/lib/care` and
  `data/care-rules`: 150 files.
- Patterns: the vendored checker's own `SecretScan.PATTERNS` (Anthropic, OpenRouter `sk-or-v1-`, OpenAI `sk-`, Google
  `AIza`/`AQ.`, Groq, Otari `otk_`, Hugging Face, xAI, GitHub, Bearer ...), plus: any `sk-` run of 20+ characters,
  `AIza` of 30+, `otk_`/`otari_` style keys, a `Bearer <20+ chars>` literal, and rules that do not depend on
  entropy: a `key`, `k`, `token`, `access_token`, `secret`, `password`, `api_key`/`apiKey` assignment or URL
  parameter (`?key=`, `&k=` ...) whose value is 20+ characters (hex, UUID-like, lowercase-only and letters-only
  values included), a UUID assigned to such a name, and any 64-character hex string. A further entropy check flags other
  32+ character tokens at 4.2 bits or more (hex, letters-only words, lowercase kebab/snake ids and URL paths are
  skipped by it). In `.js`, `.mjs`, `.ts` and `.html` files, adjacent string literals joined with `+` are
  concatenated before scanning, so a key split in two is still found.
- Allow-list: the exact string `test-not-a-key` (`ALLOWED_LITERALS`), and `ALLOWED_MATCHES` (exact path plus exact text, with a reason; one entry: the runtime's `STORE_KEY` localStorage item name in `public/agent/runtime/byok.js`, which is a name, not a secret). A real-looking key that merely contains
  it is still caught (pinned by a test).
- Names are matched case-insensitively anywhere in an identifier, so `routerKey`, `secretKey`, `providerKey`, `myKey`, `otariKey`, `credential`, `auth`, `authorization`, `pwd`, `passwd`, `bearer`, `sig` and `signature` count; also `setKey("...")`-style setters, `.set("authorization" | "x-api-key", "...")` and `?auth=`, `?sig=`, `?signature=` URL parameters.
- Known residual gaps (not covered, by decision): a key built with `join()`, a template literal or bracket access (`o["key"] = ...`), and a bare value with no key-like name and no known prefix (only the entropy check and the 64-hex rule see those).
- Result: 0 findings. Test `agent/tests/key-scan.test.mjs` pins the clean scan, positive controls for each key shape
  (fake keys are built at run time, so the test file itself holds no key-shaped literal), masked output, the
  allow-list, and no false positives on hashes, URLs, ids and `Bearer ${key}` templates.
- Checker: the same test starts a loopback server over `public/agent` and runs the vendored
  `check_site.mjs <url> --files-only --json`; `files.secrets` (F1) is `pass` ("No API key found in the 3 files
  read"). The checker reads the manifest, links and network file only; the wider scan above covers the rest.

## AC2. Stage 1 `page.key`

```
node agent/vendor/agentic-web/conformance/check_site.mjs http://127.0.0.1:<port>/ --local-site --scripted-only
```

over `serve_site.mjs public/agent` (no `CONFORMANCE_*` variable set; scripted mode never leaves the machine).
Result: `Result: PASS` (exit 0), including

- F1 `files.secrets` PASS
- P1 `page.runs` PASS (10 model requests, tool ran)
- P6 `page.key` PASS: "The check's key went only to the model router (api.otari.ai), and the page sent no provider
  a key of its own."

Not part of this story, seen in the same run: P4 `page.asks` is INFO ("saw nothing either way ... returned an
error"), P2 `page.model` INFO (skipped by design).

## AC3. Manual network-panel check (headless Chrome, stub provider)

Setup: static server for `public/agent` on `127.0.0.1:18742`, stub OpenAI-style provider on `127.0.0.1:18743`
(first request replies with a `website_get_garden_state` tool call, the second with text), Chrome driven over the
DevTools protocol (Network, Runtime, Log events; `URL.createObjectURL` hooked to capture the Export JSON blob).
Steps as a visitor: open the page, type `test-not-a-key` into the API key field, provider URL = stub, model =
`stub-model`, Save and start (page reloads), ask "What is in my garden?", wait for the tool-call turn and the reply,
click Export JSON. Capture: 104 requests, two hosts only (the page and the stub).

| Surface | Key present? | Evidence |
| --- | --- | --- |
| URLs (all 104 requests, both servers, page navigation after reload) | No | no URL contains the key; the key is never in a query string |
| Request bodies / prompts | No | both `chat/completions` bodies (system, user, assistant tool call, tool result) checked; 9 tool definitions |
| Tool arguments and results | No | `website_get_garden_state` arguments `{}`; result carries garden data only |
| Trace and Export JSON | No | exported file `agent-trace.json` (10 958 bytes; keys `version`, `generatedAt`, `events`) holds neither the key nor `Bearer` |
| DOM (outerHTML, visible text, attributes) | No | the only occurrence is the `value` of the password-type key field itself, after reload |
| Console and log | No | 2 entries (favicon 404, Chrome "password field not in a form" note), none with the key |
| Server logs of the static site / stub | see below | no URL or body has the key |

Where the key legitimately lives:

1. `Authorization: Bearer <key>` on requests to the chosen provider only (`/chat/completions` and `/models` on the
   stub). No other host received an `Authorization` header.
2. `localStorage` (`nsweb-byok-profiles-v1`) and `sessionStorage` (`nsweb-byok-tab-key`, `-key`, `-router`,
   `-model`): the runtime's design (`public/agent/runtime/byok.js`).
3. The password field's value after the reload (the runtime restores it).
4. **Loopback cookie, dev hosts only.** On `localhost`, `127.0.0.1` and `::1` the runtime mirrors the profiles,
   key included, into the cookie `nsweb_byok_profiles_v1` (`canUseByokCookie`). Observed: the browser sent it to the
   page's own origin on same-origin requests (44 of 95 requests to the local static server) and the stub provider on
   another port received 0 cookies (5 requests). Cookies are not port-scoped, so another local service on a loopback
   address could be sent it on a top-level navigation to that service; this was not tested. On a deployed site (https,
   a real host) the cookie is not written and `Secure` is set on https. It is the runtime's pinned behaviour (not
   edited here) and the key note on the page names it. Residual risk: avoid opening the site on a loopback address
   with a real key while another untrusted local server is running.

Reproduce: the driver is a throwaway script (CDP over `--remote-debugging-port`, loopback only); the same steps in
DevTools > Network (filter "Fetch/XHR", search for the key text with Ctrl+F in the network panel) give the table.

## AC4. Owner checklist (NOT DONE: owner step)

The key used for Stage 1 conformance (`CONFORMANCE_OTARI_API_KEY`) and for any recording must be revoked after use
and must not be the everyday key. Not done by this audit (no real key was ever used).

- [ ] Create a dedicated key for the conformance run and recording, with a low spending limit and a short expiry.
- [ ] Do not use the everyday key for either.
- [ ] Set it as a session variable only (`$env:CONFORMANCE_OTARI_API_KEY = "<key>"`), never in a file, issue or chat.
- [ ] After the last conformance run: `Remove-Item Env:CONFORMANCE_OTARI_API_KEY`.
- [ ] If the key was typed into the site for recording: use Delete setup (it also clears the tab's copy), clear site
      data for the origin, and check no recording or screenshot shows the key field value.
- [ ] Revoke the key in the Otari (or provider) dashboard; confirm a request with it now returns 401.
- [ ] Record the date of revocation here: ____
