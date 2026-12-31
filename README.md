# Certificate Admin Console

A local React and TypeScript console for tenant admins to review certificates, issue them to eligible learners, revoke them and download filtered CSVs. Express serves the built UI and API from the same origin. SQLite persists the data between runs.

## Run locally

Use Node.js 22.13.0 or newer for the built-in SQLite module. Tested with Node 22.13.0 and npm 10.9.2. Node 22 prints an experimental SQLite warning. From the repository root run

```sh
npm start
```

If the shell selects an older Node version, the project npm scripts look for Node 22.13.0 installed by nvm on macOS or Linux. They switch only for that command. If the pinned version is missing, run `nvm install` in the repository root. For direct `node` or `npx` commands, run `nvm use` in that terminal first. Both commands read [.nvmrc](.nvmrc).

This installs the locked dependencies with npm ci, type-checks, builds, initializes data/demo.sqlite on first use and listens on [127.0.0.1:3000](http://127.0.0.1:3000). Set PORT to change the port. The initial install needs registry access. Stop with Ctrl+C. To get fresh fixtures, stop the app and move the data directory aside before starting again.

| Actor header (X-Actor) | Tenant | Time zone | Safety 101 | First Aid | Initial certificate ID |
|---|---|---|---|---|---|
| alice@east.test | East | Australia/Sydney | 101 | 102 | 100 |
| bob@west.test | West | Australia/Perth | 201 | 202 | 200 |

Choose an actor in the header. Anyone using this demo can switch actors. The server derives tenant membership from the seeded account and ignores tenant query parameters. Keep it on loopback.

## Verification

After the initial install, run the following from the repository root. Tests create temporary databases and leave the demo unchanged.

```sh
npm run verify
npm run verify:browser
```

The first command builds and runs all A1–A7 integration tests, including the large export. Use `npm run verify -- --reporter=verbose` to see each test name. The second is an optional headless smoke test requiring installed Google Chrome and a current build.

For manual reproduction, start from the fresh fixtures. In a second shell set

```sh
api=http://127.0.0.1:3000/api
east='X-Actor: alice@east.test'
west='X-Actor: bob@west.test'
issue() {
  curl -si -X POST -H "$east" -H "Idempotency-Key: example-1" "$api/courses/$1/issue"
}
```

| Case | How to reproduce | Expected result |
|---|---|---|
| A1 | As Bob, search for EAST-001 and export. Run the three West requests below. | No East rows. All three requests return 404. No new certificate, operation or audit event. |
| A2 | Run the parallel and sequential requests below. | Same operation ID and outcomes for every request. Exactly two new certificates and two issuance events. The suite also races independent Node processes and reopens the database. |
| A3 | Run `issue 102` after A2, then `issue 101` again. | 409 for the changed course. The original result remains available. The only input is the course path. Extra JSON fields are rejected with 400 for new keys or 409 for existing keys. |
| A4 | Inspect the first A2 response, or choose Safety 101 and click Issue certificates on fresh fixtures. | Robin Park and Casey Chen receive certificates. Alex Lee is already certified. Sam Taylor is incomplete. A new operation skips previous recipients. |
| A5 | View Alex Lee in each tenant, sort by issue date and download CSV. | The same 2026-01-10T13:30:00Z appears as 2026-01-11 00:30 in East and 2026-01-10 21:30 in West. CSV and sorting use the local day. |
| A6 | Follow the large export steps below. | Two complete matching files in stable order, each under 60 seconds. The list responds during download. |
| A7 | View East certificate 100, confirm revocation, then repeat the POST below. | Both return REVOKED. Only the first transition writes an audit event. |

```sh
curl -i -H "$west" "$api/certificates/100"
curl -i -X POST -H "$west" "$api/certificates/100/revoke"
curl -i -X POST -H "$west" -H 'Idempotency-Key: west-1' "$api/courses/101/issue"
issue 101 & issue 101 & wait
issue 101
curl -i -X POST -H "$east" "$api/certificates/100/revoke"
```

To inspect persistent audit events without extra tools, run

```sh
npm run audit:events
```

### Large export

```sh
npm run seed:large
npm run start:large
```

These commands use data/large.sqlite and port 3001. The seed adds 99,999 East learners to the original Alex Lee and is safe to rerun. From a second shell run

```sh
url=http://127.0.0.1:3001/api/certificates
query='q=lee&sort=name&dir=asc'
time curl -fsS -H 'X-Actor: alice@east.test' "$url/export?$query" -o first.csv &
download=$!
sleep 0.3
curl -fsS -H 'X-Actor: alice@east.test' "$url?$query&page=2"
wait "$download"
time curl -fsS -H 'X-Actor: alice@east.test' "$url/export?$query" -o second.csv
wc -l first.csv second.csv
cmp first.csv second.csv
```

Each file has 100,001 lines including the header. For a synchronized check use npm run verify. It waits for the first response headers before fetching page two, adds a nonmatching East record, and compares both complete CSVs to independently generated expected bytes. A local run on Node 22.13.0 measured 987 ms and 764 ms, with a 214 ms list response. Hardware and load affect timings.

## Design and limitations

- List and export share literal substring search over learner and serial, and a sort allowlist (date, name, course, serial, status). The stable tie-breaker is ascending certificate ID. Lists show 20 results per page. Export includes all matches. SQLite lower() handles ASCII case folding.
- A BEGIN IMMEDIATE transaction covers idempotency lookup, writes, audit and saved response. The key is scoped to tenant and actor. The client retains a retry key for the current course until success or a course change. Reloading loses the browser key. Database uniqueness still prevents duplicate issuance. A revoked certificate remains ineligible for automatic reissue.
- Incomplete and certified learners are skipped. A serial collision fails that learner. Audit and unexpected storage errors roll back the operation. SQLite serializes writers and has a five-second busy timeout. Synchronous issuance targets small courses.
- Exports use a separate WAL reader, batches of 500 and HTTP backpressure. Initial sorting can occupy the Node event loop. The browser collects the CSV as a Blob before saving. The measured case covers 100,000 rows on a local machine.
- This public repository includes implementation and verification instructions. Native AI session exports, private instruction material and candidate-written answers are outside this public build. It is not a complete interview submission package.
