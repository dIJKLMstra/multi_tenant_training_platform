# Certificate Admin Console

A local React and TypeScript console for tenant admins to review certificates, issue them to eligible learners, revoke them and download filtered CSVs. Express serves the built UI and API from the same origin. SQLite persists the data between runs.

## Run locally

Install Git and Node.js 22.13.0 or newer with npm. The tested versions are Node 22.13.0 and npm 10.9.2. Node 22 may print an experimental SQLite warning. You can continue if the server URL appears.

**Terminal A** runs the server. If you already have the repository, open its directory and skip the clone step. Otherwise run

```sh
git clone https://github.com/dIJKLMstra/multi_tenant_training_platform.git
cd multi_tenant_training_platform
```

Start the app with one command and keep this terminal open.

```sh
npm start
```

If the shell selects an older Node version, the project npm scripts look for Node 22.13.0 installed by nvm on macOS or Linux. They switch only for that command. If the pinned version is missing, run `nvm install` in the repository root. For direct `node` or `npx` commands, run `nvm use` in that terminal first. Both commands read [.nvmrc](.nvmrc).

This installs the locked dependencies with npm ci, type-checks, builds, initializes data/demo.sqlite on first use and listens on [127.0.0.1:3000](http://127.0.0.1:3000). Set PORT to change the port. The initial install needs registry access. Stop with Ctrl+C. Open the URL in a browser. You should see **Certificates**, Alice selected and one active certificate for Alex Lee. For a guided test, jump to the [manual walkthrough](#manual-walkthrough).

| Actor header (X-Actor) | Tenant | Time zone | Safety 101 | First Aid | Initial certificate ID |
|---|---|---|---|---|---|
| alice@east.test | East | Australia/Sydney | 101 | 102 | 100 |
| bob@west.test | West | Australia/Perth | 201 | 202 | 200 |

Choose an actor in the header. Anyone using this demo can switch actors. The server derives tenant membership from the seeded account and ignores tenant query parameters. Keep it on loopback.

## Verification

After the initial install, open Terminal B in the repository root. Run the following commands there. Tests create temporary databases and leave the demo unchanged.

```sh
npm run verify
npm run verify:browser
```

The first command builds and runs all A1–A7 integration tests, including the large export. Use `npm run verify -- --reporter=verbose` to see each test name. The second is an optional headless smoke test requiring installed Google Chrome and a current build.

See the [API tests for A1–A5 and A7](tests/api.test.ts), [A6 export test](tests/export.test.ts) and [Chrome walkthrough](tests/browser.ts).

## Manual walkthrough

Use the browser for the admin workflow and Terminal B for checks the screen cannot show, such as simultaneous retries and audit counts. The commands below work in Bash or Zsh on macOS or Linux with curl installed.

**Follow the sections in order on a fresh demo.** A2 issues certificates and A4 checks those same results. Wait until A4 to click **Issue certificates**. If you already issued or revoked anything, see [Start fresh](#start-fresh).

### Prepare Terminal B

Keep the server running in Terminal A. Use the same Terminal B as above, or open a second tab in the project directory. Paste this whole block once, including the closing brace. Keep using this tab through A7 so the variables remain available.

```sh
api=http://127.0.0.1:3000/api
east='X-Actor: alice@east.test'
west='X-Actor: bob@west.test'
checks=$(mktemp -d)
echo "Saving responses in $checks"
issue() {
  curl -sS -X POST -H "$east" -H 'Idempotency-Key: example-1' \
    -o "$checks/$2.json" -w 'HTTP %{http_code}\n' "$api/courses/$1/issue"
}
curl -sS -i -H "$east" "$api/courses"
npm run audit:events
```

Expect HTTP 200, Safety 101 (101) and First Aid (102). The audit table starts with two ISSUE rows, one for each tenant. The `issue` helper takes a course ID and an output filename stem. It deliberately reuses one key so you can test retries. The files go into a temporary directory outside the repository.

### A1 · Check tenant isolation

1. In [the console](http://127.0.0.1:3000), select **West · bob@west.test** under **Acting as**. Alex Lee should have serial `WEST-001`. Both tenants have an Alex Lee, so check the serial.
2. Search for `EAST-001`. Wait for **No certificates found.** Click **Export CSV** and open the downloaded file in a text editor. Only the header should appear. Clear the search.
3. In Terminal B, try to override Bob’s tenant, then request Alice’s detail, revocation and bulk issuance directly.

```sh
curl -sS -i -H "$west" "$api/certificates?tenant=East"
curl -sS -i -H "$west" "$api/certificates/export?tenant=East"
curl -sS -i -H "$west" "$api/certificates/100"
curl -sS -i -X POST -H "$west" "$api/certificates/100/revoke"
curl -sS -i -X POST -H "$west" -H 'Idempotency-Key: west-1' "$api/courses/101/issue"
npm run audit:events
```

The first two requests return **200** with only `WEST-001`. The last three return **404** to avoid revealing East resources. The audit table still has two rows. Switch back to Alice and confirm `EAST-001` is ACTIVE.

### A2 · Retry one issuance in parallel and then sequentially

Paste this block in Terminal B. The first two requests run together. After both finish, the third retries the same operation. Separate files keep the two simultaneous responses readable.

```sh
issue 101 first &
first_pid=$!
issue 101 second &
second_pid=$!
wait "$first_pid"
wait "$second_pid"
issue 101 retry
cat "$checks/first.json"
echo
cmp "$checks/first.json" "$checks/second.json" && echo "Parallel responses match"
cmp "$checks/first.json" "$checks/retry.json" && echo "Retry matches"
npm run audit:events
```

Expect **three HTTP 200 responses** and both match messages. The entire response, including `operationId` and generated serials, must be identical. The audit table now has **four ISSUE rows** in total. Refresh the browser as Alice to see three certificates. Terminal requests do not refresh the page automatically.

### A3 · Try to reuse the key for a different request

Use the same terminal and key. First change the course to First Aid, then send an extra field for Safety 101. Finally, retry the original request.

```sh
issue 102 changed
cat "$checks/changed.json"
echo
curl -sS -i -X POST -H "$east" -H 'Idempotency-Key: example-1' \
  -H 'Content-Type: application/json' -d '{"extra":true}' "$api/courses/101/issue"
issue 101 original
cmp "$checks/first.json" "$checks/original.json" && echo "Original result preserved"
npm run audit:events
```

Both changed requests return **409 Conflict**. The original returns **200** with the saved result. No First Aid certificate appears and the audit count stays at four. A new key with unsupported body fields would return 400.

### A4 · Check each learner and try a new operation

Read the `outcomes` array printed in A2. To display it again, run `cat "$checks/first.json"`.

| Learner | First outcome | Why |
|---|---|---|
| Alex Lee | skipped | Already certified |
| Robin Park | issued | Completed and eligible |
| Sam Taylor | skipped | Incomplete |
| Casey Chen | issued | Completed and eligible |

Now select Alice and **Safety 101** in the browser. Click **Issue certificates** once. The button is disabled while the request runs. The UI uses a new key, so it checks eligibility again. Expect **Completed · 0 of 4 issued** with three already certified and one incomplete. Click **Dismiss**. There should still be three East certificates.

To see **2 of 4 issued** in the UI instead, use a fresh demo and click the button before A2. Start fresh again before following A2.

### A5 · Compare local dates and sort order

1. Search for `Alex Lee` and click **View**. Compare the issue time in the list and dialog. Click **Close**, then **Export CSV**. Open the CSV as plain text so a spreadsheet cannot reformat the date.
2. Repeat for the other actor. Both records were issued at `2026-01-10T13:30:00Z`.

| Actor | Serial | List and detail | CSV issue date |
|---|---|---|---|
| Alice (Sydney) | EAST-001 | 2026-01-11 00:30 | 2026-01-11 |
| Bob (Perth) | WEST-001 | 2026-01-10 21:30 | 2026-01-10 |

Return to Alice, clear the search and click **Issued (local)** until the arrow points up. Check that dates run earliest to latest. Click again for descending order. Export each time and compare the serial order with the table. Equal dates keep ascending certificate ID order in both directions.

### A7 · Revoke once and check the audit trail

1. As Alice, search for `EAST-001`. Click **View → Revoke certificate** and confirm. The row changes to **REVOKED**. Reopen it and check that the revoke button has disappeared.
2. In Terminal B, inspect the first event, repeat the request directly and inspect the events again.

```sh
npm run audit:events
curl -sS -i -X POST -H "$east" "$api/certificates/100/revoke"
npm run audit:events
```

Expect **200** with `{"status":"REVOKED"}`. Both audit tables should show four ISSUE rows and exactly one REVOKE row for East certificate 100 by Alice.

### A6 · Export 100,000 rows while browsing

Run this last because it uses a separate database and port. In Terminal A, press Ctrl+C to stop the demo you started, then run both commands from the repository root.

```sh
npm run seed:large
npm run start:large
```

Open [the large console](http://127.0.0.1:3001). The seed adds 99,999 East certificates to the original Alex Lee record in `data/large.sqlite`. It leaves `data/demo.sqlite` untouched. Rerunning the seed does not duplicate rows.

1. As Alice, search for `lee`. Click **Learner** until the arrow points up. The footer should show 100,000 certificates across 5,000 pages. Click **Next** and **Previous** to check pagination. **Export CSV** includes every match across all pages.
2. In Terminal B, run this self-contained check. It starts the first download in the background, requests page two, then downloads the same CSV again.

```sh
url=http://127.0.0.1:3001/api/certificates
query='q=lee&sort=name&dir=asc'
east='X-Actor: alice@east.test'
exports=$(mktemp -d)
echo "Saving CSVs in $exports"
curl -fsS -H "$east" "$url/export?$query" -o "$exports/first.csv" \
  -w 'First export %{time_total}s\n' &
download=$!
sleep 0.3
curl -fsS -H "$east" "$url?$query&page=2" -o "$exports/page.json" \
  -w 'List HTTP %{http_code} in %{time_total}s\n'
wait "$download"
curl -fsS -H "$east" "$url/export?$query" -o "$exports/second.csv" \
  -w 'Second export %{time_total}s\n'
wc -l "$exports/first.csv" "$exports/second.csv"
head -n 4 "$exports/first.csv"
cmp "$exports/first.csv" "$exports/second.csv" && echo "Exports match"
```

- Each download should finish in under **60 seconds**. The list should return **HTTP 200**.
- Each file should have **100,001 lines** including the header. The first three serials should be `EAST-001`, `LOAD-100` and `LOAD-200`. **Exports match** confirms byte-for-byte equality, including ties.
- The 0.3-second delay is approximate. If the first export finishes before the list starts, run `npm run verify` for the synchronized check. It requests page two after the first response headers, includes a nonmatching East record and compares every byte against independently generated expected output.

Stop the large server with Ctrl+C and run `npm start` to return to the original demo on port 3000.

## Start fresh

Restarting preserves changes. To repeat the walkthrough from scratch, stop both servers first. From the project root, move the entire data directory to a unique backup location. This keeps both databases and their SQLite side files together.

```sh
backup=$(mktemp -d)
mv data "$backup/data" && echo "Previous data saved in $backup/data"
npm start
```

Save the printed path if you want to restore the old data. Re-run [Prepare Terminal B](#prepare-terminal-b) for new response files. To restore later, stop the servers, move the new data directory aside and move the saved directory back to `data`.

## Troubleshooting

| Symptom | What to check |
|---|---|
| Vite reports Node 16 or a missing `constants` export | Use the project npm scripts. If needed, load nvm in this terminal, then run `nvm install` and `nvm use` from the project root. |
| `EADDRINUSE` | Open the printed URL to see if the console is already running. For a different port, run `PORT=3100 npm start` and set `api=http://127.0.0.1:3100/api` in Terminal B. |
| Connection refused or `issue: command not found` | Wait for the server URL in Terminal A. Repeat the Terminal B setup in the current tab. |
| HTTP 401 | Check that the actor headers were defined in the current tab. |
| A2 shows only skipped learners | Safety 101 may already have been issued. Check the audit table and use a fresh demo for the initial two issuances. |

## Design and limitations

- List and export share literal substring search over learner and serial, and a sort allowlist (date, name, course, serial, status). The stable tie-breaker is ascending certificate ID. Lists show 20 results per page. Export includes all matches. SQLite lower() handles ASCII case folding.
- A BEGIN IMMEDIATE transaction covers idempotency lookup, writes, audit and saved response. The key is scoped to tenant and actor. The client retains a retry key for the current course until success or a course change. Reloading loses the browser key. Database uniqueness still prevents duplicate issuance. A revoked certificate remains ineligible for automatic reissue.
- Incomplete and certified learners are skipped. A serial collision fails that learner. Audit and unexpected storage errors roll back the operation. SQLite serializes writers and has a five-second busy timeout. Synchronous issuance targets small courses.
- Exports use a separate WAL reader, batches of 500 and HTTP backpressure. Initial sorting can occupy the Node event loop. The browser collects the CSV as a Blob before saving. The measured case covers 100,000 rows on a local machine.
## Verification record and submission status

The last automated run covered all seven scenarios in ten integration tests and a separate Chrome smoke test. The browser check covers issuance, search, details, revocation, download and actor switching. The API tests cover concurrent retries and audit counts. The [decision log](ai/decision-log.md) records the export failure, fix and measured results. Manual acceptance is still in progress.

| Item | Location or status |
|---|---|
| Source and history | [Public repository](https://github.com/dIJKLMstra/multi_tenant_training_platform) · run `git rev-parse HEAD` for the checked-out revision |
| Reproduction | [Startup](#run-locally) · [Tests](#verification) · [Manual A1–A7](#manual-walkthrough) · [Limitations](#design-and-limitations) |
| AI evidence | [Session index](ai/session-index.csv) · [Export format](ai/sessions/README.md) · [Completeness declaration](ai/completeness.md) |
| Outstanding | Review the separate transcript, finalize the session end time and provide the candidate-only written answers and confirmation separately. |

The public repository excludes raw conversations, database files and the supplied assessment. No final submission has been sent.
