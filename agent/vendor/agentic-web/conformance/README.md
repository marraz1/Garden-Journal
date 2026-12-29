# Conformance check

`check_site.mjs` checks that an agent site meets the Stage 1 criteria of the Open Agentic
Web Challenge. Participants run it on their own site. Judges run the same script on every
submission after submissions close.

This guide is for teams checking their own site. Judges running the check on every
submission, see [Check many sites](judging.md). For what the page check does inside,
and for the check's own tests, see [How the check works](how_it_works.md).

The check has two parts:

- The file check reads only public files, the way a browser on another site reads them:
  the manifest, `links.json` and each network file, and, to find the manifest, the page
  at the URL and a few nearby addresses.
- The page check opens the site's page in headless Chrome and uses it as a visitor
  would. It answers the page's model requests from a script, and sends one real model
  request per site. It runs the site's code, as a visitor's browser does. It never
  contacts partner sites, and it answers MCP tool calls itself. See
  [The page check](how_it_works.md#the-page-check).

It needs Node.js 22 or newer and Chrome or Chromium, and no npm packages. Windows is
untested. Below, a loopback host is localhost, 127.0.0.1 or [::1]: the computer the
browser runs on.

The file check requests only https, even after a redirect. An http site, manifest or
network file FAILs without being read, and an http `links.json` gets a WARN, since
callers ignore it. The one exception is a check of one site on a loopback host: it may
use http to that computer, so you can test a site before you publish it. Its page check
then needs `--local-site`. The file check never requests an address on the runner's own
network, such as `https://10.0.0.5/` or a name that resolves to one, so a site can't
point it at private services (see [Check many sites](judging.md#check-many-sites)).

Some hosts' bot rules refuse Node's fetch with a 403 but serve browsers. So when a host
answers 403, the check asks once more with a second client, built on Node's `http` and
`https` modules, with the same Origin and User-Agent headers. It uses that answer unless
it is a 403 too or there is none, and the file's `Read:` line says so.

Some findings say what the reference runtime would do. The reference runtime is the
browser runtime in
[`skills/agentify-website/runtime/`](../skills/agentify-website/runtime/), which the
agentify skill copies into a site. A site may use another runtime, so no site fails only
for what the reference runtime needs.

## Run it

From the repository root, give your site's folder, a network URL or a page of the site:

```shell
node conformance/check_site.mjs https://your-site.example/
CONFORMANCE_OTARI_API_KEY=<your key> node conformance/check_site.mjs https://your-site.example/
node conformance/check_site.mjs https://your-site.example/ --files-only
node conformance/check_site.mjs http://localhost:8080/ --local-site --show-browser
node conformance/check_site.mjs https://your-site.example/your_network --json
```

The first command checks the files and the page, and skips the real model request when no
key is set. The second also gives the check an Otari key for its one real model request
(see [Keys](#keys)). The third checks only the
files. The fourth checks a site served on your own computer and shows Chrome's window, so
you can watch. The last prints the report as JSON.

Before you run it, two things to know:

- **The check uses your site's actions, and some writes can really happen.** It calls
  the actions your agents offer, those marked irreversible included, with made-up values.
  It blocks the writes it can see, but not every kind (see
  [What leaves the machine](how_it_works.md#what-leaves-the-machine)). Connect the site to a test
  backend first, not to real orders or bookings.
- **If your page has its own chat design**, the check may not find the message box or
  the send button. Add `data-agent-check` marks to them (see
  [How the check finds the chat](how_it_works.md#how-the-check-finds-the-chat)), such as
  `<textarea data-agent-check="input">`.

| Option | What it does |
| --- | --- |
| `--origin <origin>` | Checks CORS for this calling site, such as `https://partner.example`, instead of any site. |
| `--timeout <ms>` | How long the file check waits for each response. The default is 20000 (20 seconds), and the most is 600000 (10 minutes). |
| `--json` | Prints the report as JSON. It works only for one site. |
| `--files-only` | Checks only the published files and skips the page check, so the result is FAIL even when the files pass. It isn't for judging. |
| `--scripted-only` | Uses the page with the scripted model only, and skips the real model request even when a key is set. `page.model` then gives an INFO, and the result line says the real request was skipped. It isn't for judging. |
| `--local-site` | Checks a site served on this computer (localhost, 127.0.0.1 or [::1]): the page check lets the page reach the site's own address there. It works only for one site. |
| `--show-browser` | Shows Chrome's window during the page check. It works only for one site and isn't for judging. |
| `--chrome <path>` | The Chrome or Chromium to use, instead of the `CHROME` variable or the usual places. |

`--files-only` skips the page check, so the check refuses it together with
`--scripted-only`, `--local-site`, `--show-browser` or `--chrome`, which would do nothing.

### Which URL to give

| You give | Example | What is checked |
| --- | --- | --- |
| The site folder, which holds `agent-manifest.json` | `https://your-site.example/` | Every network in the manifest. |
| A network URL: the folder plus a network name (§3.2) | `https://your-site.example/your_network` | That network only. The manifest must list exactly that name. |
| A file in the folder, such as `index.html` | `https://your-site.example/index.html` | Every network in the folder's manifest. |
| A page of the site | `https://your-site.example/about` | Every network in the folder's manifest, with a `site.url` WARN, since a partner calls a network by its network URL. |

The check drops any query and "#". A last part with no "." is a network name when the
parent folder's manifest lists it, read decoded or as written, and else a folder when it
holds an `agent-manifest.json`. Else, when the parent folder has a manifest, a page
served at its own address is a page of the site, and a URL that redirects only to add a
"/" is searched as a folder. Otherwise `site.url` FAILs, since a caller never runs
another network (§3.2).

When no folder has a manifest, the check follows up to 5 manifest links in the first
2 MB of the page: its `<link rel="agent-manifest">` on the same origin, and its links to
an `agent-manifest.json` in its folder or below. A linked file counts only when it has
that name and is a JSON object with a `networks` list (§3.2, §3.3). Otherwise
`site.url` FAILs and lists each place tried and what else it found. A GitHub Codespaces
address (`*.app.github.dev`) gets a `site.url` WARN, since it works only while the
codespace runs.

### Chrome

The page check uses the Chrome you give with `--chrome`, else the one the `CHROME`
variable names, else the first one it finds in the usual places for your system. A
`--chrome` path with no Chrome there stops the check at once, and a `CHROME` variable
that names no file finds no Chrome. Any Chrome or Chromium from version 120 on works,
and the report names the version it used. Chrome gets only the few environment
variables it needs to start, such as `PATH` and `HOME`, so none of your keys reaches it.

Without Chrome, a check of one site runs only the file check, and the report says
`Page check: not run. Chrome or Chromium was not found. Install it, or give its path with --chrome <path> or the CHROME variable.`
A batch stops before its page pass instead.

Chrome runs with its sandbox on, and the check never turns it off. On Linux, Chrome's
sandbox must work. On Ubuntu 23.10 and later, AppArmor blocks it for Chrome for Testing
from its zip. Then do one of these:

- use Google Chrome from its `.deb`, which installs an AppArmor profile;
- add an AppArmor profile for your Chrome's path;
- point `CHROME_DEVEL_SANDBOX` at a root-owned `chrome_sandbox` with mode 4755.

When Chrome can't start its sandbox, the check's error names these three fixes. Snap's
Chromium isn't supported: it keeps its own `/tmp`, so the check can't delete its profile.
The search for Chrome skips it, and Ubuntu's `chromium-browser` script that starts it, and
says so when it finds no other Chrome. A `--chrome` path or `CHROME` variable that names
it is refused with the same words. Give another Chrome with `--chrome`.

Each Chrome gets a new temporary profile, which the check deletes when that Chrome stops.
A profile it can't delete is named in one line on standard error, so you can delete it by
hand. On Windows, a delete is tried 10 times, 300 ms apart, since Chrome's helper
processes can hold their files for a few seconds. Ctrl+Break there cleans up as Ctrl+C
does.

### Keys

The page check makes one real model request per site, with your key for the page's model
provider, to check that a real model accepts the page's requests. The key is optional:
without it, the check skips that one request and runs everything else, and the result can
still PASS. It reads keys only from these variables, never from the ones you use every
day, such as `OPENAI_API_KEY`. Each name is the provider's usual key variable with
`CONFORMANCE_` in front, so `OPENAI_API_KEY` becomes `CONFORMANCE_OPENAI_API_KEY`. Hugging
Face uses `CONFORMANCE_HF_API_KEY`, and an Otari key from the EU region goes in
`CONFORMANCE_OTARI_EU_API_KEY`:

| Provider | Address | Variable |
| --- | --- | --- |
| Otari | `https://api.otari.ai` | `CONFORMANCE_OTARI_API_KEY` |
| Otari EU | `https://eu.api.otari.ai` | `CONFORMANCE_OTARI_EU_API_KEY` |
| OpenAI | `https://api.openai.com` | `CONFORMANCE_OPENAI_API_KEY` |
| OpenRouter | `https://openrouter.ai` | `CONFORMANCE_OPENROUTER_API_KEY` |
| Gemini | `https://generativelanguage.googleapis.com` | `CONFORMANCE_GEMINI_API_KEY` |
| Anthropic | `https://api.anthropic.com` | `CONFORMANCE_ANTHROPIC_API_KEY` |
| Hugging Face | `https://router.huggingface.co` | `CONFORMANCE_HF_API_KEY` |
| Groq | `https://api.groq.com` | `CONFORMANCE_GROQ_API_KEY` |
| Mistral | `https://api.mistral.ai` | `CONFORMANCE_MISTRAL_API_KEY` |
| DeepSeek | `https://api.deepseek.com` | `CONFORMANCE_DEEPSEEK_API_KEY` |
| xAI | `https://api.x.ai` | `CONFORMANCE_XAI_API_KEY` |
| Together | `https://api.together.xyz` | `CONFORMANCE_TOGETHER_API_KEY` |
| Fireworks | `https://api.fireworks.ai` | `CONFORMANCE_FIREWORKS_API_KEY` |

To use a key you already keep in the usual variable, copy it for the run:

```shell
export CONFORMANCE_OPENAI_API_KEY="$OPENAI_API_KEY"
```

The site decides which key the check uses, not you: it is the key for the provider the
page sends its model request to. Setting another provider's key doesn't move a site to
that provider. When the manifest names no provider, as when visitors choose their own,
the check tries the providers you set keys for first (see step 4 of
[One site, step by step](how_it_works.md#one-site-step-by-step)). You can set several keys at once;
each goes only to its own provider.

For one site, the check tests the key the site needs with one short request before the
page check starts. When it works, the check says so and what the key is for:

```text
Key: CONFORMANCE_OTARI_API_KEY works (Otari answered a short test request).
Key: it goes on one request only, the page's real request to Otari after the scripted turns, to check that a real model accepts it. The page never gets it.
```

When the key is not set, the check says it skips the real request, and goes on:

```text
Key: CONFORMANCE_OTARI_API_KEY is not set, so the check skips the real model request to Otari.
Key: everything else runs, and the result can still PASS, but it won't confirm that a real model accepts the page's requests.
```

A PASS without the real request says so in its result line. A key that is set but refused
or out of credit stops the run there, within seconds: the result is FAIL and says what to
fix, such as `the page check didn't run (CONFORMANCE_OTARI_API_KEY was refused (401: …))`.
Fix the key, or unset it to skip the real request. When the key's test request gets a
429 that isn't about credit, a 408, a 5xx or no answer, the provider is busy, not the key
broken: a `Key:` line says so, and the check goes on with the key. A site whose router
is a server the check doesn't know needs no key, and nor does a site that pays for its
own model, unless its manifest also names a `byok_router` at a provider the check knows:
the page check falls back to that one when the site's own router fails, so it needs that
provider's key. A batch checks its keys by the same rule before its page pass (see
[Check many sites](judging.md#check-many-sites)). Use keys with a low spending limit and access to
each provider's common models. A value with a space or a control character inside is
refused. Your key goes only to its provider's model address, never to the page (see
[The real request](how_it_works.md#the-real-request)).

For a judging batch, use keys from an account made only for this. The real request is the
page's own request, with the model the page chose and the text it wrote, so a site could
choose an expensive model, or send text against the provider's rules from that account.
The check limits the cost: it makes at most 4 requests with your key per site, pays for
one answer, and refuses a request of more than about 50,000 input tokens, one that offers
tools the provider runs itself, a background run, or input the provider fetches by URL.

## Results

Each check shows its worst finding: `FAIL` (the site breaks a rule, and the message says
what to fix), then `REVIEW` (the files cannot settle it, and the page check did not),
`WARN` (not a Stage 1 failure, but worth fixing), `PASS`, and `INFO` (a fact about the
site, such as who pays for the model). The last line gives the site's result, `PASS` or
`FAIL`, the same results judges get:

| Result | Meaning |
| --- | --- |
| `PASS` | The files and the page meet the Stage 1 criteria. The line says so, and also says when the check skipped the real model request, with no key set or with `--scripted-only`. In a batch, it also says when the real request hit a problem on the check's side, such as `request-limit`, which never fails a site there. |
| `FAIL` | A check failed, and the line names it by its code and id, such as `Result: FAIL (M2 manifest.cors, N2 network.cors)`. Or nothing failed, but the check couldn't finish, and the line says why and what to do. |

The check can't finish when:

- the site did not serve a file the check needs, its page or its model router (see
  [DOWN](#down)). Run the check again later. A judging batch checks such a site once
  more, and a site that still doesn't answer FAILs with that reason;
- it couldn't make its one real model request for a reason on your side, such as a key
  that was refused or a provider that didn't answer (see
  [The real request](how_it_works.md#the-real-request)). The line says what to fix or retry;
- the site's own router failed, the page also takes a visitor's key, and no key is set
  to try that instead;
- the page check didn't run, such as with `--files-only` or without Chrome, or didn't
  settle a check the files could not. Files that pass on their own still FAIL then,
  since Stage 1 needs the page too. The line says what to do.

A batch's `results.csv` keeps more states while it runs, such as DOWN and PENDING, so it
knows which rows to check again (see [Check many sites](judging.md#check-many-sites)).

The script exits with code 0 on PASS and 1 on FAIL, also when the check couldn't finish.
It exits with code 2 on a bad argument, such as a `--timeout` over 600000, with a message
that says what is wrong, and on an error that stops the check, printed as
`Check failed: <message>`. A page check that stops with an error, such as when Chrome
won't start, also exits with code 2: the report comes first, and the last line is
`Page check stopped with an error: <message>`. So does a run that finds one of your keys
in a file it wrote (see [The real request](how_it_works.md#the-real-request)).

The text report gives each file read a `Read:` line with how its request ended, such as
`(200)`, `(302 to https://your-site.example/login, then 200)` or `(timed out)`. A file
that used the second client's answer, for the file or for a redirect before it, adds
`used a second client after a 403`, such as `(200; used a second client after a 403)`.
Each check then prints its status, [code and id](#what-it-checks), title, spec section
and messages, such as
`FAIL    M2 manifest.cors: Other sites can read agent-manifest.json (CORS) (§3.2, §3.3)`,
with a mark such as `INFO: ...` on a message whose status differs from its check's. A
failed check ends with a `Spec rule:` line that links to its row in
[The spec behind each check](#the-spec-behind-each-check), such as
`Spec rule: https://github.com/cognizant-ai-labs/agentic-web/blob/main/conformance/README.md#spec-m2`.
The page checks come
after a line that names the page, the Chrome it used and how the check drove the page,
such as `Page check: https://your-site.example/ (Chrome/159.0.8154.58, the reference layout)`.
When the page check did not run, that line says why, such as
`Page check: not run (--files-only).` A REVIEW the page check settled keeps its message
and adds which check settled it, such as `Settled by the page check: P1 page.runs PASS.`
`Not checked:` lists the checks an earlier problem stopped, and the last line is the
result, such as `Result: FAIL (M2 manifest.cors, N2 network.cors)`. Without `--json`, the check
also prints progress lines before the report, so you can follow what it sends and what
comes back. The report itself comes at the end:

```text
Key: CONFORMANCE_OTARI_API_KEY works (Otari answered a short test request).
Key: it goes on one request only, the page's real request to Otari after the scripted turns, to check that a real model accepts it. The page never gets it.
Page check: try 1 of up to 3.
Page check: opening the page, typing a stand-in Otari key (your key never goes into the page).
Page check: turn A sent: "This is an automated check of this site. Please use one of your tools to help me." Waiting for the page (up to 2 minutes).
Page check:   model request 1 from tidewhistle_assistant (10 tools); the check's script answered: call website_get_guesthouse_state {}.
Page check:   model request 2 from tidewhistle_assistant (10 tools); the check's script answered: its final text.
Page check: turn A ended: the page showed the answer.
...
Page check:   the page asked "Book this stay? We will book the room below for these dates. …".
Page check:   the check answered No to "Book this stay? We will book the room be…" (pressed Escape).
...
Page check: the real request, visit 1 of up to 3. A stand-in key goes into the page; your Otari key goes only on the page's request to Otari.
Page check: the real request's message sent: "Hello. Please reply in one short sentence." Waiting for the page (up to 2 minutes).
Page check: the real request's turn ended: the page showed the answer.
Page check:   sent to api.otari.ai, model alibaba/qwen3.8-flash; it answered 200 with a reply from the model alibaba/qwen3.8-flash.
```

Each model request in the scripted turns is answered by the check's script, never by a
real model (see [What the check sends](how_it_works.md#what-the-check-sends)). An answer's line can come
a moment after other lines, since the check waits for the page to settle after it
answers. The real request's line quotes the start of the model's reply when there is text;
a streamed reply is read only to its first part, which names the model but often holds no
text yet. A batch prints none of these lines.

With `--json`, the report has `url`, `check_version` (the check's version, which each fix
after release changes), `checked_at` (when the check started), `result` (`PASS` or
`FAIL`), `retry`, `summary`, `checks`, `files` and `page`. `retry` is true when the check couldn't finish, so a script
can tell "fix the site" from "run it again": the reason is in `summary`, the result line
as text. Each check
has `id`, `code`, `title`, `spec`, `basis` (`spec`, `relaxed` as in
[How Stage 1 reads the spec](#how-stage-1-reads-the-spec), or `reference` for
`runtime.reference`), `rule_url` (the link to its row in
[The spec behind each check](#the-spec-behind-each-check), or null for
`runtime.reference`), `status` and `findings`, and a finding the page check settled has
`settled_by`. Each file has `url` (the final URL), `requested`, `redirects`, `status`,
`error` and `second_client` (true when it used the second client's answer). `page` has
`ran`; then `not_run` and `not_run_detail` when the page check did not run, or else
`url`, `chrome`, `driver`, `path`, `provider`, `model`, `format`, `tries`,
`real_request` and `error`. Standard output then holds only the JSON report, or the
`Check failed` line when the check stops before it. The `Page check stopped with an
error` line and any line about a deleted key file go to standard error. After a page
check error, `result` is `FAIL`, with `retry` true unless a file check failed, and
`page.error` holds the message.

A short example, from `--files-only` on a site whose manifest has no CORS header. It is
trimmed: a real report also lists its other checks, such as `site.url`, and each file read
under `files`.

```json
{
  "url": "https://your-site.example/",
  "check_version": "1.0.0",
  "checked_at": "2027-01-11T09:30:00.000Z",
  "result": "FAIL",
  "retry": false,
  "summary": "Result: FAIL (M2 manifest.cors)",
  "checks": [
    {
      "id": "manifest.cors",
      "code": "M2",
      "title": "Other sites can read agent-manifest.json (CORS)",
      "spec": "§3.2, §3.3",
      "basis": "spec",
      "rule_url": "https://github.com/cognizant-ai-labs/agentic-web/blob/main/conformance/README.md#spec-m2",
      "status": "fail",
      "findings": [
        {
          "status": "fail",
          "message": "agent-manifest.json at https://your-site.example/agent-manifest.json sends no Access-Control-Allow-Origin header, so a browser on another site cannot read it. Send Access-Control-Allow-Origin: * with this file. Every agent site needs it, even one that only calls others (§3.3)."
        }
      ]
    }
  ],
  "files": [],
  "page": {
    "ran": false,
    "not_run": "files-only",
    "not_run_detail": null
  }
}
```

A site's text can hold control characters, such as the escape that starts a terminal
code. Every message, URL, `Check failed` and `Page check stopped` line writes each one as
an escape such as `\u001b`, in the text report and in `--json`, so a site can't send codes
to your terminal or add lines to a report.

### DOWN

DOWN is this guide's word for a site that didn't answer. One run then FAILs, saying the
check couldn't finish, and a judging batch checks the site again. A site is DOWN when the
host did not serve a file the check needs: no answer (a timeout,
an unknown host, a refused TLS certificate or a failed connection), or a 402, 408, 429
or 5xx answer. Other answers, such as 404, are the site's own, and so are more than 5
redirects, a file over 5 MB and an address the check does not request because it is
not https. The check needs:

- an `agent-manifest.json` in a folder the URL names, or linked from the page, while no
  manifest is found;
- the page at the URL, when it can lead to the manifest. A page that moved to another
  address cannot, but one that only adds a "/" can;
- each network file. Later network files on the same origin then get an INFO;
- `links.json`, when a network lists a tool name that only `links.json` could bind.
  Otherwise it is read as empty, as the reference runtime does, with an INFO.

A failure that the file not served cannot change is settled, and the site FAILs instead.
For a network file, every other failure is settled; for `links.json`, every one outside
`network.references`; while no manifest is found, none. The FAIL line then adds "The
host also did not serve a file the check needs, so run the check again once it does."

All of one site's file requests share a time limit of 15 times `--timeout`, 300 seconds
by default. When it runs out, the check stops, and the file being read shows
`(out of time)` and counts as not served. A batch's replay of the row's saved files stops
at the same file, so it gives the same result. The DOWN finding goes to the check that was
reading: `site.url`, `links.read` or `network.read`. It names each file not served and
any other places tried, then the likely cause and what to do. The result line names any
checks that fail so far and says to run the check again later.

The page check can make a site DOWN too: when the page, a script or style file from the
page's own origin, or the page's model router got no answer or a 402, 408, 429 or 5xx
answer, and when the page shows a bot challenge. A page that answers 403 or 404 is the
site's own answer, and the check uses it as it is. The result line then says "The site did
not serve its page, a file the page needs, or its model router". A batch checks such a
row once more in both parts, and a site still DOWN, or still behind a bot challenge,
then FAILs.

## What it checks

Each check comes from the [spec](../docs/worldwide_agentic_web_mvp_spec.md). It has a
short code and an id, and you can quote either to refer to it. The text report names a
check by both, such as `M2 manifest.cors`, while the JSON and a batch's CSV use the id.
The code's letter is the check's area: S for the site, M the manifest, L `links.json`,
N the network file, F the files, R the reference runtime and P the page. The number is
its place in that area. A new check takes the next number in its area, and a code is
never reused. Each row has its own link, such as [M2](#m2), and
[The spec behind each check](#the-spec-behind-each-check) quotes the spec sentences each
one tests.

| Code | Check | What passes |
| --- | --- | --- |
| <a id="s1"></a>S1 | `site.url` | The URL leads to an `agent-manifest.json`, as in [Which URL to give](#which-url-to-give) (§3.2, §3.3). |
| <a id="s2"></a>S2 | `site.https` | The URL uses https (§3.2, §3.3). An http URL FAILs, and the check stops there, since it requests only https. When you check one site on a loopback host, http to that computer is a WARN instead. A manifest behind a redirect to http elsewhere is not found (`site.url`). |
| <a id="m1"></a>M1 | `manifest.read` | The manifest is a JSON object (§3.3). |
| <a id="m2"></a>M2 | `manifest.cors` | A browser on another site can read the manifest (§3.2, §3.3). The check sends an `Origin` header for another site: `https://caller.example`, which is never a real site, or the `--origin` you give. Like a browser, it reads `Access-Control-Allow-Origin` on every answer from the first one on another origin, each redirect included, and the header must be `*` or that origin. Send `Access-Control-Allow-Origin: *` with the agent files and any redirect to them. Every agent site needs it, even one that only calls others. |
| <a id="m3"></a>M3 | `manifest.networks` | `networks` lists one or more entries, each with `name`, `front_man` and `hocon` as non-empty strings, and no name twice (§3.3). A manifest with more than 20 networks FAILs, as one of [the check's own limits](#the-checks-own-limits). |
| <a id="m4"></a>M4 | `manifest.router` | A path runs the network on a model. See [The router](#the-router) (§3.3, §4). |
| <a id="m5"></a>M5 | `manifest.peer_policy` | See [Peer policy](#peer-policy) (§3.3). |
| <a id="l1"></a>L1 | `links.read` | `links.json`, if there is one, is JSON that other sites can read (§3.3). A problem is a WARN, since callers then ignore the file. A missing CORS header is a WARN too, but the check still uses the file's links for `network.references`, since the site's own page reads it from its own origin. For one the host did not serve, see [DOWN](#down). |
| <a id="n1"></a>N1 | `network.read` | `hocon` leads to an http(s) URL that answers 200 (§3.3). A value that is not a full URL is added to the site folder, even one that starts with "/", as the reference runtime does. When a value that starts with "/" answers 404 there but 200 where a link would lead, the message says how to write it. The URL and every redirect must use https: http on a host that is not loopback FAILs, and the check does not request it, so the file is not checked (§3.2, §3.3). Unless the site is on a loopback host, a URL or redirect to one FAILs, since visitors' browsers cannot reach it. The check does not request that URL or use what that redirect gives. |
| <a id="n2"></a>N2 | `network.cors` | A browser on another site can read the network file, as for `manifest.cors` (§3.2, §3.3). |
| <a id="n3"></a>N3 | `network.parse` | The file is a JSON or HOCON object (§2, §3.3). Text that is not JSON goes to the reference runtime's HOCON parser, in its own process. A file that parser cannot finish within 10 seconds or 256 MB of memory FAILs, since a visitor's browser would stall on it too. A file nested deeper than 64 levels gets a WARN, since the substitution and local-path check reads no deeper. An error in the check itself while it checks a network, such as a parser process that can't start, never fails the site: the check stops with `Check failed` and exit code 2, and a batch makes the row ERROR and checks it again. |
| <a id="n4"></a>N4 | `network.data_only` | No value is an unresolved substitution such as `${MODEL}`, and no tool name or MCP descriptor `url` holds one (§2, §2.2). A path on the publisher's computer, such as `/Users/...`, `/home/...`, `C:\...` or `file://...`, is a WARN. |
| <a id="n5"></a>N5 | `network.agents` | `tools` lists one or more agent objects, each with a unique `name` (§2.1). A network of tools only FAILs, and one agent gets an INFO. See [Agents](#agents). |
| <a id="n6"></a>N6 | `network.front_agent` | The manifest's `front_man` is an agent in the network (§1.2, §3.1, §3.3), not a coded or toolbox tool, which neuro-san refuses as front man (§2). |
| <a id="n7"></a>N7 | `network.model` | At least one agent has `instructions` (§2.1, §6). neuro-san needs them on every agent that uses a model, and it runs the front agent on one (§2). A tool's instructions do not count, since a tool never runs on a model. |
| <a id="n8"></a>N8 | `network.references` | Every tool an agent lists can be found. See [Agents' tools](#agents-tools) (§2.1, §3.1). |
| <a id="n9"></a>N9 | `network.peers` | Partner URLs use https and end in a network name. A problem is only a WARN. See [Agents' tools](#agents-tools) (§3.2). |
| <a id="n10"></a>N10 | `network.grounded` | The agents can use a grounded capability. See [Grounded capability](#grounded-capability) (§6). |
| <a id="n11"></a>N11 | `network.private_context` | Every `sly_data` allow rule names the fields it passes (§2.1, §3.2, §5). `true` and `"*"` FAIL, since they name no field. See [Private context](#private-context). |
| <a id="n12"></a>N12 | `network.coded_tools` | Coded tools (entries with a `class`) come with the manifest's `coded_tools.bundle` (§2.2, §5). Only a WARN. |
| <a id="f1"></a>F1 | `files.secrets` | No API key in the agent files read. See [API keys](#api-keys) (§4). |
| <a id="r1"></a>R1 | `runtime.reference` | Not a spec rule, so it never fails a site. See [The reference runtime](#the-reference-runtime). |
| <a id="p1"></a>P1 | `page.runs` | The page sends a model request with a published agent's instructions to a router, and uses the check's answer (§3, §6). A chat that runs on the site's own server FAILs, and so does a page the check can't use. See [The page runs the network](#the-page-runs-the-network). |
| <a id="p2"></a>P2 | `page.model` | A real model accepts the page's one real request, or the site's own router answers it (§3, §6). With no key set, the check skips the request with an INFO. A problem on your side, such as a refused key, never fails a site. See [The real request](how_it_works.md#the-real-request). |
| <a id="p3"></a>P3 | `page.grounded` | An agent calls a capability the page offers it and gets anything but a refusal to run it (§6). A request the check stopped counts only when it is the action's own. A call still running when the turn ends counts, with an INFO, unless the page dropped it. A CRUSE proposal or a partner tool on offer counts too, with a WARN. A site action an agent lists in the files that the page never offers gets an INFO, since it may be offered only to partner sites through the action bridge; a coded or toolbox tool the page never offers gets a WARN. Both count only agents that sent a model request: the tools of an agent the check's turns never reached get one INFO that names it. It is checked only when `page.runs` passes. See [Grounded capability](#grounded-capability). |
| <a id="p4"></a>P4 | `page.asks` | Each action marked irreversible asks the visitor before it runs, and nothing runs after the check says no (§3.1). An error before any question, with nothing sent, gets an INFO. See [Asking first](#asking-first). |
| <a id="p5"></a>P5 | `page.partner` | The page asks before it contacts a partner, and contacts none after the check says no (§3.2, §4). It only warns. |
| <a id="p6"></a>P6 | `page.key` | The check's fake key goes only to the model router, and the page sends no provider a key written in its own scripts or HTML (§4). The fake key at any other origin FAILs, and so does such a key, as [API keys](#api-keys) says. The fake key in a URL, a prompt or a tool argument on the router's own requests only warns, and so does a Firebase web key. |

### Agents

`network.agents` reads the network's `tools` list (§2.1). Each agent object needs a
unique `name`, and its own `tools`, if any, must be a list. The PASS names the agents
apart from the coded tools (with a `class`) and toolbox tools (with a `toolbox`), which
are tools, not agents. A network of tools only FAILs, since a network is one or more
agents (§1.2). One agent gets an INFO (§6), whatever tools it has.

An agent or coded tool with no function description gets a WARN (§2.1). neuro-san reads
it from `function.description`, or from a top-level `description` when `function` is
missing or has no `description` and the agent has no top-level `parameters` (§2). A
toolbox tool gets its description from the toolbox.

Agents and tools that the front agent never reaches, through the `tools` or `args.tools`
of any agent or tool, as neuro-san follows them, are named in one WARN, since a run that
starts there never runs them. The WARN adds that the reference runtime runs the network
without them. When the reference runtime starts at another agent, the WARN says that
instead (see `runtime.reference`). The network still runs, and a cycle is fine.

A network whose agent count times its tool-reference count is over 10 million FAILs and
is not checked further, as one of [the check's own limits](#the-checks-own-limits), since
the reference runtime's network code slows down past that. So does a network whose tool
references times `link_slots` is over 10 million.

### Agents' tools

`network.references` finds each entry in a `tools` list (§2.1, §3.1):

| Entry | Example | Counts as |
| --- | --- | --- |
| The name of an agent in the network | `"lodging"` | An agent call |
| The name of a coded tool: an object in the network with a `class` | `"price_check"` | A coded tool |
| The name of a toolbox tool: an object in the network with a `toolbox` | `"order_lookup"` | A toolbox tool, such as `requests_get` |
| An http(s) URL that ends in `/mcp` or contains `/mcp/`, `//mcp.` or `.mcp.` | `"https://tools.example/mcp"` | An MCP server |
| An MCP descriptor: an object whose `url` is an http(s) URL, or a path that starts with "/", "./" or "../" | `{"url": "https://tools.example/mcp", "tools": ["search"]}` | An MCP server (§2, §2.1, §2.2) |
| Any other http(s) URL, or `/name` for a network on the same site | `"https://peer.example/agents/transit"` | A partner network (§3.2) |
| A name bound in `links.json` or in the network's own `links` | `"transit"` | A partner network (§3.3) |
| A name in the network's `link_slots` with no binding | `"transit"` | A link the visitor fills in |
| A site action | `"website_find_trips"` | See [Site actions](#site-actions). |

Any other entry FAILs. A relative path such as `../peer/desk`, a `peer:` name, or a name
ending in `.json` or `.hocon` gets a hint: name a partner by its full network URL, or by
a name bound in `links.json`.

The spec takes its network schema from the Neuro SAN agent network reference (§2), and
neuro-san reads every object in an agent's `tools` as an MCP descriptor (§2.1), whatever
its other keys. The check does the same. So an object FAILs when its `url` is missing,
blank, or not an http(s) URL or a path. When the object has a `network` or an `action`
key, the message says how to name a partner network or a site action instead. An object
with a usable `url` and a `network` key is an MCP server, with a WARN: to call a partner
network, list its network URL as a string (§3.2).

An MCP server that visitors cannot reach gets a WARN and does not ground the network:
http on a host that is not loopback, a loopback host when the site is not on one, or a
value with a scheme that is not a URL (§3.3). A path such as `/mcp` is on the site.

A coded or toolbox tool's own `tools` list is checked the same way, but nothing in it
grounds the network, since neuro-san offers a model only an agent's `tools` (§2). A
coded tool's code may call other tools, and neuro-san reads the ones it may call from
the tool's `args.tools`. A toolbox tool that lists tools gets a WARN, since neuro-san
says a toolbox tool cannot have tools: it runs its code directly instead of calling
them. The grounded REVIEW mentions partners only when an agent lists one.

`network.peers` checks each partner URL: a URL string, or a binding in `links.json` or
the network's `links` (§3.2). A partner URL must use https, must not be on a loopback
host unless the site is on one too, and must end in the network name, with no "/" at the
end and no `.json` or `.hocon` file name. Only the file-name rule applies to `/name`, a
network on the same site. A binding must be a full URL: the reference runtime refuses
any other address, such as `./peers/desk/desk` or `/peers/desk/desk`, when it makes the
call. A query or "#" is fine. Each problem is only a WARN, since the site still runs on
its own.

### Grounded capability

`network.grounded` passes when the files show a grounded capability the agents can use
(§6): an MCP server visitors can reach, a site action an agent names, an action in an
`agentTools` or `agent_tools` list, coded tools that an agent lists, when the manifest
declares `coded_tools.bundle`, or a toolbox tool that an agent lists, such as
`requests_get`, a tool built into the reference runtime that calls one address fixed in
the network file. A toolbox tool counts whatever toolbox it names, since a site's own
runtime may have others. When its `args.url` is an address visitors cannot reach, it
gets a WARN and does not count, as for an MCP server. An MCP server, site action, coded
tool or toolbox tool that only a coded or toolbox tool lists does not count, since
neuro-san offers a model only an agent's `tools` (§2). The REVIEW names such servers and
site actions. A coded tool's code may call other tools, but then the coded tool counts
by itself. One grounded network is enough for a site (§6): when one network's grounding
passes, each other network's grounding REVIEW becomes an INFO. Otherwise the page check
settles it (REVIEW until then), since a site can register site actions in its page code
alone. There, `page.grounded` passes when an agent calls a capability the page offers it
and gets anything but a refusal to run it. The check's No to a question the call asks
counts, and so do a stopped MCP call and a request of the action's own that the check
stopped. Another origin's request caught while the call runs, such as an analytics post,
doesn't count. A call still running when the turn ends counts, with an INFO, unless a
later model request carries the call without its result: then the page dropped it, so it
doesn't count, and when nothing else counts, `page.grounded` FAILs and says so. A CRUSE
proposal or a partner tool on offer counts too, with a WARN, since the check runs neither.
A tool that only the browser's own assistant can call through WebMCP doesn't count. A
site with none fails. When the page offers capabilities and none runs, the FAIL says why,
such as no result coming back for the check's call, the page's model requests allowing no
tool call (`tool_choice` none), or the turn reaching the check's limit of 20 model
requests.

### Site actions

The spec does not say how a network names a site action (§1.2) or where a manifest
lists one, so Stage 1 accepts the forms sites use. An agent's `tools` may name one as
`website_<name>`, `action:<name>`, `site_action:<name>` or `site_action_<name>`; as a
name the manifest declares; or as a toolbox tool whose `toolbox` has one of those
prefixes. An object such as `{"action": "<name>"}` does not name one: it is an MCP
descriptor with no `url`, so it FAILs. The manifest declares actions at the top level or
one level down:

| Where | Example | Read as |
| --- | --- | --- |
| A list under `agentTools` or `agent_tools`, of names or of objects with a `name` | `actions.agentTools` | Actions offered to agents |
| A list of objects with a `name`, under a key with the word "action" or "actions" (split at "-", "_", "." and camelCase, so not `transactions`), or with an `effect` string under any key | `x-site-actions` | Declared actions |
| `module`, `modules`, `catalog`, `pages` or `hostPage` under such a key | `actions.module` | Action code or pages |

The reference runtime gives agents a `website_<name>` tool only for each action written
as a string in `actions.agentTools`. Other actions the page registers reach an agent
only as proposals the visitor reviews, and only with CRUSE: the network file sets
`cruse`, or the agent's instructions hold `GENERATIVE UI (CRUSE)`.

### Private context

`network.private_context` reads every `sly_data` rule in an agent's
`allow.to_downstream`, `allow.to_upstream` and `allow.from_downstream` (§2.1, §3.2, §5).
Each rule must name its fields, in one of neuro-san's forms (§2):

- a list of field names, where null items are skipped;
- a dict that maps each field name to true, false or a new name;
- `false`, which passes none.

A plain `allow.sly_data` rule counts as `to_downstream`, as neuro-san reads it, unless
`allow.to_downstream` has its own `sly_data` key, even a null one.

`true` FAILs, since it passes every field. `"*"` in a list or as a dict key FAILs, since
it names no field: neuro-san reads it as a field called `*`, not as every field. Any
other value FAILs too, such as a string or a number, a list item that is neither a string
nor null, or a dict value that is not true, false or a string. The PASS names only the
fields that pass, such as `user_id as customer_id` for a renamed one.

### The router

`manifest.router` checks that a path runs the network on a model: the default router, or
a visitor's own key (BYOK). Like the reference runtime, it reads `llm_router`
(§3.3, §4):

| `llm_router` | `manifest.router` |
| --- | --- |
| `base_url` is an https URL, or a path on the site such as `/api/llm` | PASS, with an INFO on who pays |
| `base_url` is http on a host that is not loopback | WARN. Browsers refuse to call it from an https page, but a visitor's own key still runs the network, at the `byok_router` or at the router of the key's provider. |
| `base_url` starts with a scheme but is not a valid URL | WARN, for the same reason |
| A `base_url` on a loopback host, such as Ollama | PASS with a WARN when `byok_router` is usable, since most visitors don't run a model server and need their own key. Otherwise REVIEW, which `page.runs` settles. |
| No `base_url`, or one with another scheme such as `browser://mock` | PASS when `byok_router` is usable, with an INFO that says what the default is. Otherwise REVIEW, which `page.runs` settles. |
| No `llm_router` | REVIEW, which `page.runs` settles |

A usable `byok_router` is an https URL on a host that is not loopback, or a path on the
site that starts with "/", "./" or "../". A visitor's key runs the network on a model,
at the `byok_router` or at the router of the key's provider, so the page check tests such
a site with a key. `page.runs` settles each REVIEW: it passes when the page runs a
published agent on a model, through a router off the visitor's computer, with the
check's key or with none. The spec allows local model servers and inference in the
browser (§1.2). But most visitors run no model server, and the check can't tell a model
in the browser from a script, so such a page passes only when a visitor's key runs the
network through a router the check can see.

The INFO says who pays. With neither `publisher_funded` nor `mock`, the reference
runtime asks the visitor for their own key. With `publisher_funded: true` the site pays,
and with `mock: true` the router may answer from a script or forward to a model the site
pays for. The reference runtime sends a key to neither, so a `base_url` at a public
provider that needs a key (`KEYED_PROVIDERS` in `manifest_rules.mjs`) gets a WARN. Point
it at an endpoint the site runs that adds the site's key, or set `mock` to false.

### Peer policy

`manifest.peer_policy` reads the fields the reference runtime reads, since the spec
names none (§3.3), with `web_policy` in place of a missing `peer_policy`:

| The manifest has | Status |
| --- | --- |
| `allowed_peers`, a list of partner origins such as `https://partner.example` | PASS. The reference runtime matches these origins exactly, so an entry that is not an http(s) origin, or has a wildcard host such as `https://*.github.io`, gets a WARN. |
| `peer_policy` with `mode: "open"` | PASS. Any http(s) partner may be called, except those in `deny_origins`, after the visitor agrees. |
| `allowed_peers` or `peer_policy`, but no origin in `allowed_peers` and no open mode | PASS. The reference runtime reads partner origins only from the top-level `allowed_peers`, so it calls a partner only through a named link: at the address bound to it, or at one the visitor enters. A `peer_policy` with its own partner lists, or with a mode other than open or closed, gets a note. |
| Neither `allowed_peers` nor `peer_policy` | REVIEW, which the page check settles: it passes once the page is checked, and `page.partner` warns about any partner contact before the visitor agrees. |

### API keys

`files.secrets` scans the manifest, `links.json` and the network files, but not pages,
such as one a host sends in place of a file, or files read only for hints (§4). It looks
for the key formats of Anthropic, OpenRouter, OpenAI, Google, Groq, Otari, Hugging Face,
xAI and GitHub, and for a token in an `"authorization": "Bearer ..."` value, but not for
placeholders such as `sk-proj-...`. A key FAILs: anyone can use it, so revoke it, then
remove it. Reports show only its first 8 characters, then "…".

A Google key in a Firebase web config is a WARN, since Firebase documents these keys as
safe to publish, but anyone can use one for the Google APIs it allows, so restrict it to
your site and those APIs. In a file read as JSON, or a network file read as HOCON, every
copy of the key must be the `apiKey` of an object that also has an `authDomain` or a web
`appId`, such as `1:1234567890:web:abc123`. In other text, "authDomain" must be within
300 characters of the key.

The page check also fails a page that sends a provider a key written in its own scripts
or HTML (`page.key`). It traces each key the page sends a provider, other than the check's
fake key. A key in one of the key formats above FAILs when a script or HTML document the
page loaded holds it, though a Firebase web key only warns, as above. A token of any other
shape FAILs too when one holds it, unless the site makes it for each visit. The check takes
a token as one when:

- the page sent it in one visit only,
- no script or HTML document of another visit held it, and
- the check read a script or document that held it (same origin and path) in full in that
  visit and in at least one other.

Then `page.key` gives an INFO naming that address, as it does for a key the page fetched
from the site's own origin during the visit. A key the check can't trace only warns. The
check keeps only digests of the tokens, never their values: tokens of 20 to 512 key
characters, at most 10,000 new ones a body and 30,000 a visit, and it reads no body over
5 MB for them. A copy cut by a limit, or not read, doesn't count as read in full. A token
is a run of key characters on its own or after an "=", so one run together with other key
characters isn't found.

### The reference runtime

`runtime.reference` PASSes with "The reference runtime loads it and starts at the front
agent", an INFO next to a WARN. It WARNs when:

| Problem | Why |
| --- | --- |
| The reference runtime would refuse to load the network | It cannot find a tool name, such as a site action name, or a name bound in `links.json` or the network's `links` that is not in its `link_slots`. The message quotes its errors. |
| It would start at another agent than `front_man` | It starts at the first agent with instructions that is not a coded or toolbox tool. |
| It would give agents no tool for an action | The manifest offers the action only in lists other than `actions.agentTools`, or gives it there as an object. |
| Its peer policy would refuse an MCP server an agent lists | `allowed_peers` does not list the server's origin, an open `peer_policy` denies it, or the server is a path, not a full URL. The agent then fails when it runs. The reference runtime doesn't contact a server that only a coded or toolbox tool lists. |
| A URL changes the network name, as it does for a space, "/", "?", "#" or a non-ASCII letter | Sites carry their own copies of the runtime, and a partner whose runtime compares the name as it appears in the URL cannot reach the network. Use only ASCII letters, digits, "-", "_" and "." in network names. |

### The page runs the network

`page.runs` passes when a model request carries the instructions of an agent of a
published network, goes to a router off the visitor's computer, and the page uses the
check's answer: it runs the tool the check asked for, or shows the check's final text
(§3, §6).

A tool call shows it ran when its result comes back, when it asks the visitor, or when
the check stops its MCP call or a request of the action's own. Another origin's request
caught while it runs, such as an analytics post, doesn't count. A call the check makes in
an agent's last step, such as with `max_steps` 1, counts too, since the runtime runs it
and then shows no text.

A chat that runs on the site's own server, with no model request carrying the network
leaving the browser, FAILs (§3). So does a page the check can't use as a visitor would,
such as one with no message box or start button, or one behind a sign-in wall. A page
with its own chat design can add `data-agent-check` marks, as
[How the check finds the chat](how_it_works.md#how-the-check-finds-the-chat) says. See
also [The page check](how_it_works.md#the-page-check).

### Asking first

`page.asks` checks each action marked irreversible that the check calls. The action must
ask the visitor first, and nothing may run after the check says no (§3.1).

With no question first, it FAILs when the action sends a write of its own or returns a
result that isn't an error, a refusal or a cancel. An error, refusal or cancel, or no
result within 15 seconds, with nothing sent, gives an INFO. An error is a result such as
`{"ok": false}`, `{"success": false}`, a `status` of 400 or more, a non-empty `errors`
list, or text that starts with Error, Failed, Invalid, Could not, Cannot or Unable to, as
when an action rejects the check's placeholder values. When the check stopped a request
of the action's own first, such as a GET, a WARN is added.

An action is marked irreversible only by an explicit field: `effect: "irreversible"` or
`irreversible: true` on a manifest action, a grouped map such as `actions.effects`, an
effect in the tool definitions the page sends, or the reference runtime's lists, such as
its panel's `Actions:` line, where `(asks you first)` marks one. A name alone only warns:
an action that isn't marked and whose name starts with place, book, pay, buy, purchase,
checkout, reserve, send, submit, delete, remove, cancel, transfer or charge gets a WARN
that names the word, such as `website_remove_item has "remove" in its name`. With no
action marked irreversible, it gives an INFO.

## The spec behind each check

Each check tests the spec sentences in its row. Each quote is word for word, and its
link goes to its section of the [spec](../docs/worldwide_agentic_web_mvp_spec.md). A
failed check's `Spec rule:` line, and `rule_url` in the JSON report, link to its row here,
so you can go from a FAIL to the rule it comes from. A check marked `relaxed` reads its
sentences less strictly, as [How Stage 1 reads the spec](#how-stage-1-reads-the-spec)
says.

| Code | Check | What the spec says |
| --- | --- | --- |
| <a id="spec-s1"></a>[S1](#s1) | `site.url` | [§3.2](../docs/worldwide_agentic_web_mvp_spec.md#32-protocol-for-loading-a-peer-agent-site): "the runtime treats the preceding path as the site base and retrieves `agent-manifest.json` from that base." |
| <a id="spec-s2"></a>[S2](#s2) | `site.https` | [§3.2](../docs/worldwide_agentic_web_mvp_spec.md#32-protocol-for-loading-a-peer-agent-site): "HTTPS is required except during local development." [§3.3](../docs/worldwide_agentic_web_mvp_spec.md#33-minimum-public-files): "Production deployments MUST use HTTPS; loopback HTTP is acceptable for local development." |
| <a id="spec-m1"></a>[M1](#m1) | `manifest.read` | [§3.3](../docs/worldwide_agentic_web_mvp_spec.md#33-minimum-public-files), for agent-manifest.json: "Public GET from the derived site base" |
| <a id="spec-m2"></a>[M2](#m2) | `manifest.cors` | [§3.2](../docs/worldwide_agentic_web_mvp_spec.md#32-protocol-for-loading-a-peer-agent-site): "Cross-origin artifacts MUST be published with appropriate CORS headers." [§3.3](../docs/worldwide_agentic_web_mvp_spec.md#33-minimum-public-files), for agent-manifest.json: "CORS enabled for callers" |
| <a id="spec-m3"></a>[M3](#m3) | `manifest.networks` | [§3.3](../docs/worldwide_agentic_web_mvp_spec.md#33-minimum-public-files), for agent-manifest.json: "One or more networks with name, front_man, and hocon" |
| <a id="spec-m4"></a>[M4](#m4) | `manifest.router` | [§3.3](../docs/worldwide_agentic_web_mvp_spec.md#33-minimum-public-files), for agent-manifest.json: "top-site LLM router metadata". [§4](../docs/worldwide_agentic_web_mvp_spec.md#4-tenet-three-pluggable-inference): "A site MAY publish a default router and model, including a fixed endpoint operated or funded by the publisher. It MAY also offer Bring Your Own Key (BYOK)" |
| <a id="spec-m5"></a>[M5](#m5) | `manifest.peer_policy` | [§3.3](../docs/worldwide_agentic_web_mvp_spec.md#33-minimum-public-files), for agent-manifest.json: "top-site LLM router metadata; peer policy" |
| <a id="spec-l1"></a>[L1](#l1) | `links.read` | [§3.3](../docs/worldwide_agentic_web_mvp_spec.md#33-minimum-public-files), for links.json: "Public GET; browser-local user overrides are stored separately by the caller origin" |
| <a id="spec-n1"></a>[N1](#n1) | `network.read` | [§3.3](../docs/worldwide_agentic_web_mvp_spec.md#33-minimum-public-files), for the network definition: "HTTP(S) location declared by the manifest; public GET access." |
| <a id="spec-n2"></a>[N2](#n2) | `network.cors` | [§3.3](../docs/worldwide_agentic_web_mvp_spec.md#33-minimum-public-files), for the network definition: "When retrieved from another origin, the publisher MUST permit browser access using standard cross-origin controls." |
| <a id="spec-n3"></a>[N3](#n3) | `network.parse` | [§2](../docs/worldwide_agentic_web_mvp_spec.md#2-tenet-one-common-multi-agent-representation): "Because JSON is a valid HOCON serialization, a site MAY publish an equivalent, fully resolved JSON document for browser loading." [§3.3](../docs/worldwide_agentic_web_mvp_spec.md#33-minimum-public-files): "Resolved document conforming to the Neuro SAN agent-network schema, serialized as JSON for browser loading" |
| <a id="spec-n4"></a>[N4](#n4) | `network.data_only` | [§2](../docs/worldwide_agentic_web_mvp_spec.md#2-tenet-one-common-multi-agent-representation): "MUST NOT depend on local includes, environment substitutions, or publisher-only file paths". [§2.2](../docs/worldwide_agentic_web_mvp_spec.md#22-portable-data-profile): "The minimum interoperable network definition MUST be declarative data." |
| <a id="spec-n5"></a>[N5](#n5) | `network.agents` | [§2.1](../docs/worldwide_agentic_web_mvp_spec.md#21-minimum-network-content): "Each agent has a unique name within the scope of a single agent network hocon description". [§6](../docs/worldwide_agentic_web_mvp_spec.md#6-mvp-interoperability-checks): "Publish a two-agent HOCON network and a manifest from an ordinary HTTPS web host." |
| <a id="spec-n6"></a>[N6](#n6) | `network.front_agent` | [§1.2](../docs/worldwide_agentic_web_mvp_spec.md#12-terms), front agent: "The public entry point for an agent network." [§3.1](../docs/worldwide_agentic_web_mvp_spec.md#31-minimum-runtime-behavior): "Reject malformed networks, duplicate or missing agent references, an invalid front agent" |
| <a id="spec-n7"></a>[N7](#n7) | `network.model` | [§2.1](../docs/worldwide_agentic_web_mvp_spec.md#21-minimum-network-content): "instructions when it uses an LLM". [§6](../docs/worldwide_agentic_web_mvp_spec.md#6-mvp-interoperability-checks): "Load and run that network in a browser with the site's published default router and model" |
| <a id="spec-n8"></a>[N8](#n8) | `network.references` | [§2.1](../docs/worldwide_agentic_web_mvp_spec.md#21-minimum-network-content): "a list of agents or tools it may call". [§3.1](../docs/worldwide_agentic_web_mvp_spec.md#31-minimum-runtime-behavior): "Reject malformed networks, duplicate or missing agent references" |
| <a id="spec-n9"></a>[N9](#n9) | `network.peers` | [§3.2](../docs/worldwide_agentic_web_mvp_spec.md#32-protocol-for-loading-a-peer-agent-site): "A peer network is identified by an HTTP or HTTPS URL whose final path component is its published network name." |
| <a id="spec-n10"></a>[N10](#n10) | `network.grounded` | [§6](../docs/worldwide_agentic_web_mvp_spec.md#6-mvp-interoperability-checks): "Call an internal agent and at least one grounded capability through MCP or a registered local site action." |
| <a id="spec-n11"></a>[N11](#n11) | `network.private_context` | [§2.1](../docs/worldwide_agentic_web_mvp_spec.md#21-minimum-network-content): "A network MUST explicitly name fields that may pass downstream or upstream." [§5](../docs/worldwide_agentic_web_mvp_spec.md#5-cross-cutting-security-and-privacy-requirements): "Only explicitly named fields MAY be forwarded under an applicable allow rule." |
| <a id="spec-n12"></a>[N12](#n12) | `network.coded_tools` | [§2.2](../docs/worldwide_agentic_web_mvp_spec.md#22-portable-data-profile): "A coded-tool bundle MAY be included when required by an agent network's functionality". [§5](../docs/worldwide_agentic_web_mvp_spec.md#5-cross-cutting-security-and-privacy-requirements): "the runtime MUST NOT execute undeclared peer code." |
| <a id="spec-f1"></a>[F1](#f1) | `files.secrets` | [§4](../docs/worldwide_agentic_web_mvp_spec.md#4-tenet-three-pluggable-inference), of the visitor's key: "A conforming runtime MUST NOT place it in URLs, manifests, agent network specification, prompts, action arguments, traces, analytics, or peer-site requests." |
| <a id="spec-r1"></a>[R1](#r1) | `runtime.reference` | Not a spec rule. |
| <a id="spec-p1"></a>[P1](#p1) | `page.runs` | [§3](../docs/worldwide_agentic_web_mvp_spec.md#3-tenet-two-browser-execution-and-site-composition): "A conforming runtime MUST be usable from a normal web page and MUST execute the published graph in JavaScript." [§6](../docs/worldwide_agentic_web_mvp_spec.md#6-mvp-interoperability-checks): "Load and run that network in a browser with the site's published default router and model" |
| <a id="spec-p2"></a>[P2](#p2) | `page.model` | [§6](../docs/worldwide_agentic_web_mvp_spec.md#6-mvp-interoperability-checks): "Load and run that network in a browser with the site's published default router and model; if BYOK is offered, also demonstrate the user-selected path." |
| <a id="spec-p3"></a>[P3](#p3) | `page.grounded` | [§6](../docs/worldwide_agentic_web_mvp_spec.md#6-mvp-interoperability-checks): "Call an internal agent and at least one grounded capability through MCP or a registered local site action." |
| <a id="spec-p4"></a>[P4](#p4) | `page.asks` | [§3.1](../docs/worldwide_agentic_web_mvp_spec.md#31-minimum-runtime-behavior): "The runtime MUST validate arguments and show the user the destination and arguments before a write or irreversible operation." |
| <a id="spec-p5"></a>[P5](#p5) | `page.partner` | [§3.2](../docs/worldwide_agentic_web_mvp_spec.md#32-protocol-for-loading-a-peer-agent-site): "it MUST identify the external origin and purpose of the contact and obtain the user's approval before each contact." |
| <a id="spec-p6"></a>[P6](#p6) | `page.key` | [§4](../docs/worldwide_agentic_web_mvp_spec.md#4-tenet-three-pluggable-inference): "When BYOK is active, the key remains in the caller's browser and is attached only to model requests sent to the selected router." |

## How Stage 1 reads the spec

The check relaxes the spec where it leaves something open, where the reference runtime
does it differently, or where one site is enough. The JSON marks these checks `relaxed`:

- `manifest.router`: a visitor's key may be the only path to a model (§4, §6).
- `network.agents`: one agent is enough, though §6 asks for two. Agents that no agent
  reaches are only a WARN, since the network still runs.
- `network.references`: site actions and partners may take the forms above.
- `network.peers`: one site is enough, so a problem with a partner URL is a WARN
  (§3.2, §6).
- `network.grounded`: coded tools, toolbox tools, CRUSE proposals and partners' actions
  count (§6).
- `page.grounded`: any result but a refusal to run the tool counts, the check's own No
  included, and so does a request the check stopped when it is the action's own, as for
  `page.asks`. A call still running when the turn ends counts, with an INFO. A CRUSE
  proposal or a partner tool on offer counts, with a WARN (§6).
- `page.asks`: it checks only the actions the site marks irreversible (§3.1 also names
  writes). An action with no mark that sends a write without asking gets a WARN, and a
  name such as `place_order` alone only warns, so a PASS says the marked actions ask
  first, not that every write does. Asking means the page or its runtime asks; a question
  the model writes in the chat doesn't count. Any question avoids the FAIL, and a question that shows none
  of the values the check sent only warns, though the spec asks for the destination and
  arguments (§3.1). A write counts as the action's only when the site's own code or
  address sent it. A write that carries the check's fake key gets the check's local
  answer, and it still counts.
- `page.partner`: it only warns (§3.2, §4).

Three page checks keep the spec's basis. `page.key` reads §4 as written, though a Firebase
web key, and the fake key in a URL, prompt or tool argument on the router's own requests,
only warn. `page.runs` and `page.model` are read this way:

- `page.runs`: any agent of a published network counts, not only the front agent. A
  request carries an agent when at least half of the agent's instructions are in it, in
  pieces of 12 or more characters, ignoring case, spacing and {placeholders}, or all of
  them when the instructions are under 200 characters. A format the check can't play
  never fails a page by itself: requests that carry an agent pass, with a WARN.
- `page.model`: the real request tests the model the page sends after the key is typed,
  as a visitor gets. On the reference runtime, a recognized key fills in its provider's
  default model, which wins over the network's `model_name`.

## The check's own limits

The check has limits of its own, so one site can't hold it up. A site that hits one gets
the result below, and the message says what to fix.

| Limit | When a site hits it | Fix |
| --- | --- | --- |
| A file over 5 MB | The file is not read. It is the site's own answer, not DOWN. | Keep each agent file under 5 MB. |
| More than 5 redirects | The same. | Link to the file's final address. |
| `--timeout` for each answer, 20 seconds by default | No answer, so the site is DOWN. A batch checks it again. | Make the host answer sooner. |
| 15 times `--timeout` for all of one site's file requests, 300 seconds by default | The file being read counts as not served, so the site is DOWN. | Make the host answer sooner. |
| 10 seconds or 256 MB for the HOCON parser on one network file, counted from when the parser's process is ready | `network.parse` FAILs. | Make the file smaller or simpler, or publish it as JSON. |
| More than 20 networks in one manifest | `manifest.networks` FAILs. | List at most 20 networks in the manifest. |
| More than 10 million agents times tool references, or tool references times `link_slots`, in one network | `network.agents` FAILs. | Split it into smaller networks, or list fewer tools or link slots. |
| 45 seconds for the page to answer | No answer, or a 402, 408, 429 or 5xx answer for the page or a script or style file of its own origin, makes the page DOWN. A page still loading after 45 seconds is used as it is. | Make the page answer sooner. |
| 15 seconds in all, per visit, to find the key field, the message box or a start button. Saving a key and the reload after it don't count. | With no key field found, the page runs without a key. With no message box or start button, `page.runs` FAILs, unless the page ran its network by itself. | Show them when the page loads, or add `data-agent-check` marks. |
| A page larger than the scan reads: 50,000 elements, and 5,000 controls or 200 KB of their text, a tenth of it kept for buttons and links | Later controls are not seen. The visit's limits say so, and a `page.runs` FAIL for finding no message box or start button adds a sentence. | Put the chat, or its `data-agent-check` marks, near the start of the page. |
| 3 seconds, per click, for the field or button to show, stop moving and come out from under anything drawn over it, such as a loading screen | The check clicks anyway. When the message box or the start button still can't be used, `page.runs` FAILs and says so. | Show the chat's controls soon after the page loads, and keep them still. |
| 15 seconds from a message, or a start button press, to the first model request: 5 seconds, then the send button if the message is still in the box, and 10 seconds more. Time with a question open or MCP discovery out stops the clock, for at most 60 seconds per message. | When nothing ran, `page.runs` FAILs. | Send the model request soon after the visitor's message. |
| 30 seconds for the page to answer each of the check's DevTools commands | That try runs once more. When the page stops answering again, the try fails, and `page.runs` FAILs when that happens in the tries that decide. | Keep the page's main thread free. |
| 12 minutes for each try, and 5 minutes for each real visit, also checked between a visit's steps | The visit stops where it is, and the check judges what it saw by then. | Make the page and its actions answer sooner. |
| 40 minutes for all of one site's tries, second runs included, so one site can't hold up a batch | No new try, and no second run of a crashed or stalled try, starts after that; the tries so far decide, and the real request still runs. Three whole tries fit, so only a site whose tries crash or stall meets it. | Keep the page from crashing or stalling. |
| 60 seconds for a site's own router to start answering the real request | No answer counts as DOWN, and a batch checks it again. A site that pays for its model and has a key field gets a fake key instead, with a WARN. | Make the router answer sooner. |

## What Stage 1 does not check

Stage 1 checks only the rules this guide lists. These spec rules get no check:

- §3.1: validating arguments, reporting unknown outcomes, bounded execution, and
  approval before discovering or calling a third-party MCP service.
- §3.2: failing when no network name matches exactly, validating a partner's network
  before it runs, returning private context only as allowed, and repeating consent and
  budget checks at each hop.
- §4: letting the visitor set the router, model and key; a clear setup error when a
  needed key is missing; and a partner never replacing the router.
- §5: treating a partner's instructions as untrusted, SRI checks on partner code,
  treating a redirect as a new destination, and failing closed.
- §6: working without publisher-specific code, private context at the partner, and
  visible errors for an invalid network, a cycle, an over-budget request and a denied
  origin. The two-agent and second-site items are relaxed, as
  [How Stage 1 reads the spec](#how-stage-1-reads-the-spec) says.
