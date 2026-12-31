# Implementation decisions

The entries below describe the public build. The original planning and implementation conversation is excluded from this public repository. These entries do not replace a native session export.

| Decision | Reason | Evidence |
|---|---|---|
| Use built-in SQLite instead of adding a native database dependency | The approved revision prioritized a clean install on Node 22.13.0. Composite foreign keys protect relationships even if a caller supplies another tenant’s course ID. | Schema 6557717, A1 in 9a8a96a. A fresh clone of da1c31d started with npm start. |
| Keep issuance synchronous and persist the entire response | The demo needs a retry to return the original per-learner result. A single transaction can commit it together with the audit and certificates. Large write batches can block other requests. | API 9a8a96a, separate process verification da1c31d. |
| Correct the streaming implementation | The first large test disconnected with an HTTP socket error. Server logging exposed a finalized SQLite statement between yields. Keeping a strong reference until the stream closes fixed both full downloads. | Initial implementation 9a8a96a, fix and full byte comparison d03fb2d. |
| Defer a worker thread | The batched reader met the measured time budget and allowed the list request to complete. Initial SQL sorting still runs synchronously. | A6 benchmark in tests/export.test.ts at d03fb2d, timings in README. |
