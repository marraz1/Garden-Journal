# Check many sites

This guide is for judges who run the conformance check on every submission. For what
each check tests and how to read a result, see the [conformance check guide](README.md).
For what the page check does inside, see [How the check works](how_it_works.md). A
loopback host is localhost, 127.0.0.1 or [::1]: the computer the browser runs on.

Judges check every submission with `--batch`. The input is a text file with one URL and
an optional label per line, or a CSV export when you give `--column`. `--timeout`,
`--origin`, `--files-only`, `--scripted-only` and `--chrome` work as for one site. The
batch refuses `--json`, `--local-site`, `--show-browser`, a blank column name, and a
column option without `--column`.

```shell
node conformance/check_site.mjs --batch sites.txt --out results/
node conformance/check_site.mjs --batch submissions.csv --column "Site URL" --fallback-column "Try it out links" --label-column "Project Title" --out results/
node conformance/check_site.mjs --resume results/results.csv
node conformance/check_site.mjs --rerun 2,5 results/results.csv
node conformance/check_site.mjs --reevaluate results/results.csv
node conformance/check_site.mjs --finalize results/results.csv
```

| Option | What it does |
| --- | --- |
| `--batch <file>` | The input file. |
| `--out <folder>` | The folder for `results.csv` and each site's reports. It is needed with `--batch`. A new batch refuses a folder that already holds an earlier batch's `results.csv` or `batch_state.json`, so it can't replace that run's state, and prints the `--resume` command that goes on with it. A plain list whose line doesn't start with an http or https URL also stops the batch before it writes anything, naming the line but not showing it, since a CSV export given without `--column` would otherwise put names and emails in the results. |
| `--column <name>` | The CSV column that holds the site URL. Without it, the file is read as text. |
| `--fallback-column <name>` | The column to read when the site column has no site URL. It needs `--column`. |
| `--label-column <name>` | The column that holds each row's label, such as the project title. It needs `--column`. |
| `--concurrency <n>` | How many sites to check at once. The default is 6. At most 3 page checks run at once, each in its own Chrome. |
| `--retry-delay <ms>` | How long to wait before DOWN sites are checked again. The default is 180000 (3 minutes), 0 means no wait, and the most is 3600000 (one hour). |
| `--resume <results.csv>` | Finishes a stopped batch: the rows with no final page result, then the end steps, with the options the batch started with. `--timeout`, `--chrome`, `--concurrency` and `--retry-delay` given here replace the batch's. |
| `--rerun <rows> <results.csv>` | Runs the page check again for these rows, such as `2,5`, into the same results. `all` means every row the page check ran on, and every ERROR row. It takes the same options as `--resume`. |
| `--reevaluate <results.csv>` | Turns each row's saved evidence into findings again, and rewrites the rows whose result changed. |
| `--finalize <results.csv>` | Settles the rows still in ERROR. Use it only when Stage 1 results are due. |

In a text file, blank lines and lines that start with "#" are skipped, and a row's
number is its line number. In a CSV export, the header is row 1, and a column name
matches whatever its case and outer spaces. A cell may hold several URLs. The batch
checks the first http(s) URL that is not code, a video, a write-up or a hosting
platform's own address, such as `github.com`, `youtube.com` or `vercel.app` (see
`SKIP_HOSTS` and `PLATFORM_HOSTS` in `batch_run.mjs`), so `your-site.vercel.app` is
checked. When the site column has none, the batch reads the fallback column, and a row
with none in either gets NO URL. `other_urls` lists the other URLs of the cells read.
Only URLs and labels are copied, so names, emails and other columns stay out of the
results. Keep the export and the results out of this repository. A batch requests only
https, with no exception for a loopback host. An http site, manifest or network file
FAILs without being read, and an http `links.json` gets a WARN. For every request a page
makes, the page check refuses loopback, private and link-local addresses, and this
computer's own addresses with the IPv6 /64 of each public one. The file check refuses the
same addresses, by number or by a name that resolves there, before it sends anything: such
a site, manifest or network file FAILs as one the check did not request, never DOWN. A
check of one site still reaches this computer, so a team can check a site before
publishing it. Neither part can know your router's public address behind NAT, other
public subnets of your network, or networks with public addresses reached through a VPN,
and the file check's fetch looks a name up again when it connects, so a name that answers
differently the second time isn't caught. So run the whole batch, both parts, off office
networks and VPNs, on a machine with nothing private listening on it, and on a network
with nothing reachable at its public address.

A batch runs in this order:

1. The file pass checks the files of 6 sites at a time, or `--concurrency`.
2. Before the first page check, the batch checks that Chrome is version 120 or newer and
   starts on this computer. Otherwise it stops with
   `Stopped before the page pass: the page check needs Chrome or Chromium 120 or newer that starts on this computer (<reason>). Install it, then run this, with --chrome <path> if it is not in the usual place:`
   and the command that goes on.
3. It checks every key the rows need, as a check of one site does: the key of each
   provider a row's manifest names as its default router or `byok_router`, such as Otari
   or OpenAI, and for a row that names no router, the first key the check tries that is
   set. It sends each key
   that is set a short test request, and prints which keys work, such as
   `Keys: Otari and OpenAI work. Not set: Anthropic, Groq.` A needed key that is not set
   only skips those rows' real request, with a line such as
   `Keys: CONFORMANCE_HF_API_KEY is not set, so 1 row skips the real model request.`, and
   their `real_request` cell says `not made: no-key-set`. A needed key that is set but
   doesn't work stops the batch with
   `Stopped before the page pass. These keys are set but don't work:`, a line for each,
   such as `CONFORMANCE_HF_API_KEY: refused (401: Invalid credentials) (1 row needs it)`,
   then `Fix them, or unset them to skip the real request, then run:` and the command that
   goes on. A test request that gets a 429 that isn't about credit, a 408, a 5xx or no
   answer doesn't stop it: the provider is busy, not the key broken, so a line such as
   `Keys: CONFORMANCE_OPENROUTER_API_KEY couldn't be tested just now: busy (429: …)` says
   so and the batch goes on with the key. Each real request retries a busy provider, and
   the batch makes a last try at its end. With `--scripted-only`, it checks no key.
4. The page pass runs 3 page checks at a time, each in its own Chrome. A key that runs
   out of credit or is refused during the pass stops the batch with
   `Stopped: the Otari key in CONFORMANCE_OTARI_API_KEY ran out of credit. Fix it, then run:`,
   or `was refused` for a refused key, and the command that goes on. The page checks
   still running finish.
5. The end steps: DOWN rows of either part are checked again in both parts after
   `--retry-delay`, and a row still DOWN FAILs. Rows whose model provider had trouble
   get one last real request. ERROR rows are checked once more. A row that turns DOWN at
   its ERROR retry or its last try still gets its one DOWN re-check. A row that meets
   provider trouble only at the last DOWN re-check stays INCOMPLETE, and gets its last
   try at the next `--resume`.

The command each stop ends with is on its own line, indented by two spaces:
`node conformance/check_site.mjs --resume <results.csv>`, with `--timeout`, `--chrome`,
`--concurrency` and `--retry-delay` added when they were given. A word with a space or
another character a shell reads is in single quotes, so the line can be pasted as it is.

After a stop, fix the cause, then run the command the stop printed: `--resume` with the
batch's `results.csv`. It runs every row with no final page result, the row a stop cut
short included, then the end steps for every row that still needs them. It takes only
`--timeout`, `--chrome`, `--concurrency` and `--retry-delay`, and keeps the batch's values
for those you leave out. The batch's other options come from `batch_state.json` too, so a
run goes on the way it started, on the same Chrome. Its rows' file results come from
their saved files, not from new requests. A row whose saved files are there but can't be
read becomes ERROR and stays ERROR in that run, printed as
`[resume] row N ...: ERROR, since <file> can't be read (<reason>).`: it is not read from
the network in its place. Delete that file, then run `--rerun N` to check the row again.

`--rerun <rows>` clears those rows' page results and runs them again the same way, such as
after a fix to how the check drives a page, plays the model or gates requests. A row the
page check never ran on, such as one whose files failed, is left as it is. `--resume` and
`--rerun` both stay part of the same judging run, but `--rerun` starts a new count of the
requests that carry your key. A rerun row keeps its one DOWN re-check. When its page is
down and it already had that re-check, it FAILs at once, and its `first_problem` starts
with "The site was down when the check ran again after a fix to the check, and it already
had its one second check in this judging run."

`--reevaluate` checks a fix to how evidence becomes findings. For each finished row, it
replays the file check from the row's `.files.json`, turns its `.page.json` into
findings again, and rewrites the row when its result changed, printing each change, such as
`[reevaluate] row 12 Harbor https://your-site.example/: PASS -> FAIL`. It uses no
network, no Chrome and no key. A row that had no page check, and whose replayed file
result now passes or needs review, becomes PENDING, printed as
`[reevaluate] row 12 Harbor https://your-site.example/: FAIL -> PENDING (needs a page check)`,
and the run ends with the `--resume` command that checks those rows. A row whose file
check stopped with an error saved no files, so `--reevaluate` passes over it.

`--finalize` is for when Stage 1 results are due. A row still in ERROR keeps what its
finished tries showed. Checks that no try finished take the file check's result, with an
INFO, and a REVIEW that no try settled passes, since a problem on the checker's side never
fails a site. Each change is printed the same way, starting `[finalize]`. A row whose file
check stopped with an error has no file result to fall back on, so it stays ERROR, printed
as `[finalize] row N ...: stays ERROR, since its file check stopped with an error.` The
run then ends with the `--rerun <rows>` command that checks those rows again once the
check is fixed. A row whose `.files.json` is there but can't be read stays ERROR too, and
its line says to delete that file, then run `--rerun N`.

Both `--reevaluate` and `--finalize` name each row whose `.files.json` or `.page.json` is
missing or can't be read, such as
`[reevaluate] row N ...: skipped, since <file> can't be read (<reason>).` `--finalize`
says `stays ERROR` instead of `skipped`, and treats a missing `.page.json` as a page check
that finished no try. `--reevaluate` prints `No result changed.` only when it changed and
skipped no row, and `--finalize` prints `No page check is in ERROR, so nothing was settled.`
in the same case.

Each site prints a line when its file check ends, such as
`[1/3] PASS    row 2 Harbor https://your-site.example/`, and another when its page
check ends, such as `[page 1/2] PASS    row 2 Harbor https://your-site.example/`. The
first number is the row's place in that pass, and rows checked at once print their lines
in the order they finish, so `[page 3/190]` can come before `[page 2/190]`. A row a stop
cut short prints `STOPPED` in place of its result. The batch writes `results.csv`
and `batch_state.json` after the file pass and after each page check. When rows are
DOWN, it waits for `--retry-delay`, checks them once more, since the first request can
wake a host that sleeps when idle, and writes the table again. A row still DOWN then
FAILs, since keeping the site up is the team's job. Its `first_problem` starts with "The
site was still down at a second check 3 minutes later." and goes on with the reason,
while its saved reports keep what the second check found: a FAIL that says the check
couldn't finish. A FAIL row is settled, so it is not checked again.
Stopping during the wait keeps the table as it was, and `--resume` makes the end steps
still due. The last line counts the results, such as
`PASS 2, REVIEW 0, INCOMPLETE 0, PENDING 0, FAIL 1, DOWN 0, ERROR 0, NO URL 0. Results: results/results.csv`.
A row whose page check is still to come counts as PENDING, and one whose last try is due
as INCOMPLETE, whatever its file result. The lines of any stop, or the command to run
next, follow it.

| File | What it holds |
| --- | --- |
| `results.csv` | One row per input row: `row`, `label`, `url`, `result`, `failed_checks`, `review_checks`, `first_problem`, `other_urls`, `page_result`, `real_request` and `settled_reviews`. The `result` column keeps the batch's working states, such as DOWN and PENDING, while each row's JSON report gives only PASS or FAIL. With `--files-only`, which isn't for judging, a row whose files pass says PASS here and FAIL in its JSON report, since the page check didn't run. The check columns hold check ids separated by spaces. `failed_checks` includes a check that was reading when the host did not serve a file. For a DOWN row in the first table, `first_problem` names that file, and a row still DOWN at the second check becomes a FAIL that says so first. For a FAIL row, it is the first settled failure, and for a REVIEW row the first REVIEW message. `page_result` is `PASS` (no page check failed), `FAIL`, `DOWN`, `INCOMPLETE` (its last real request is still due), `ERROR`, `NOT RUN` or `PENDING`. `real_request` is `made: <status> (<fault>)`, `not made: <reason>`, such as `not made: request-limit` when the 4 requests a site may get with your key were already used, or `not needed` when `page.runs` failed. `settled_reviews` lists each REVIEW the page check settled, such as `manifest.router:PASS`. A cell that starts with `=`, `+`, `-` or `@`, such as a project name, gets a `'` in front, so a spreadsheet shows it as text instead of running it as a formula. |
| `batch_state.json` | The batch's options, `--timeout`, `--chrome`, `--concurrency` and `--retry-delay` included, and each row's state, with the requests its page checks made with your key, so `--resume` and `--rerun` go on the way the run started. For a URL that `results.csv` masks, such as one with a key in its query, it keeps the URL as given. |
| `sites/row-NNNN.txt` and `.json` | The site's text report, and its JSON report with `row` and `label`. NNNN is the row number. |
| `sites/row-NNNN.files.json` | Every file read, as it was read: `url` (the final URL), `requested`, `redirects` (each hop's `url`, `status` and `access_control_allow_origin`), `status`, `error`, `content_type`, `access_control_allow_origin`, `x_vercel_error`, `second_client` and `text`. |
| `sites/row-NNNN.page.json` | The page check's evidence: each try and visit, with the requests, model requests, tool calls and questions it saw, the limits it met, the real request's outcome, and every script and document the page loaded with its SHA-256. One over 5 MB, on the wire or once decoded, is listed without a hash and not read. |
| `sites/row-NNNN.page.png` | A screenshot of a page where the check found no message box or start button. |
| `sites/row-NNNN.page.prev.json` and `.page.prev.png` | The first attempt's evidence and screenshot, kept aside while the batch's ERROR retry of the row runs. |

The table, the reports, the evidence and the printed lines mask API keys, but
`files.json` does not, nor does `batch_state.json` for a URL it keeps. They also write
each control character as an escape such as `\u001b`, labels included. `files.json`
keeps each file's text exactly, with every control character as a JSON escape, so
printing it can't drive a terminal either.
NO URL rows have no report files. When the check of one site stops with an error, its
row gets ERROR, with `The check stopped with an error: <message>.` as its
`first_problem` and no report files, and the other sites are still checked. When its
page check stops with an error, such as when Chrome won't start, the row gets ERROR with
`The page check stopped with an error: <message>.` and keeps its file reports and its
REVIEWs. A row still in ERROR after the batch checked it once more stays so until
`--finalize`. The ERROR retry keeps the first attempt's evidence and screenshot aside
while it runs. When the retry also ends in ERROR after finishing fewer tries, they are put
back, so `--finalize` keeps what the finished tries showed. A retry that a stop or Ctrl+C
cuts short is still due, and `--resume` runs it. Use an empty `--out` folder for each new
run, so earlier reports do not stay next to the table. A fresh batch first removes the
page files of its own rows that an earlier batch left in `--out`; other files there are
kept and never read. The batch exits with code 0 once it has written its results, and
with code 2 when it cannot run: a bad argument, an input file it cannot read, a column
that is not in the CSV, or a `results.csv` it cannot write. It also exits with code 2
when it stops for Chrome or a key, and when a file it wrote held one of your keys.
