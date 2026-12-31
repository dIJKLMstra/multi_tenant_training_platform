# Implementation decisions

All entries refer to [session 01a2cafe-b72e-7063-8e77-a0d5780c1b9b](session-index.csv) on 2026-12-31. Times below are UTC. The original design proposed better-sqlite3 and a CSV worker. The review prioritized reproducibility and the four workflows.

| Session evidence | Verification |
|---|---|
| Accepted revision, 07:41–07:47 | [Database setup](../server/db.ts) and [A1](../tests/api.test.ts#L35) |
| Consistency decision, 07:48–07:53 | [Concurrent retries](../tests/api.test.ts#L60) and [two independent processes](../tests/api.test.ts#L137) |
| Corrected implementation, 07:51:44–07:52:15 | The HTTP socket closed mid-export. At 07:51:55 the server reported a finalized statement. [Regression test](../tests/export.test.ts#L10) |
| Performance tradeoff, 07:53:15 | Two 100,000-row exports took 987 ms and 764 ms. The concurrent list took 214 ms. [Streaming implementation](../server/read.ts) |
| Setup correction, 08:00–08:01 | The user reported Node 16. Reproduced that shell and verified clean startup, ten tests and Chrome using the [project runtime](../scripts/with-node.cjs) in f4f64df. |

| Decision | Reason | Evidence |
|---|---|---|
| Use built-in SQLite instead of adding a native database dependency | The approved revision prioritized a clean install on Node 22.13.0. Composite foreign keys protect relationships even if a caller supplies another tenant’s course ID. | Schema 6557717, A1 in 9a8a96a. A fresh clone of da1c31d started with npm start. |
| Keep issuance synchronous and persist the entire response | The demo needs a retry to return the original per-learner result. A single transaction can commit it together with the audit and certificates. Large write batches can block other requests. | API 9a8a96a, separate process verification da1c31d. |
| Correct the streaming implementation | The first large test disconnected with an HTTP socket error. Server logging exposed a finalized SQLite statement between yields. Keeping a strong reference until the stream closes fixed both full downloads. | Initial implementation 9a8a96a, fix and full byte comparison d03fb2d. |
| Defer a worker thread | The batched reader met the measured time budget and allowed the list request to complete. Initial SQL sorting still runs synchronously. | A6 benchmark in tests/export.test.ts at d03fb2d, timings in README. |
