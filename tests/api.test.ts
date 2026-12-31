import { fork } from "node:child_process";
import { once } from "node:events";
import { beforeEach, afterEach, it, expect } from "vitest";
import request from "supertest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server/app.ts";
import { issue } from "../server/write.ts";

let ctx: ReturnType<typeof createApp>, dir: string, file: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "certs-"));
  file = join(dir, "test.sqlite");
  ctx = createApp(file);
});
afterEach(() => {
  ctx.db.close();
  rmSync(dir, { recursive: true });
});
const alice = "alice@east.test",
  bob = "bob@west.test",
  base = "/api/certificates";
const get = (path: string, actor = alice) =>
  request(ctx.app)
    .get(base + path)
    .set("X-Actor", actor);
const post = (path: string, actor = alice) =>
  request(ctx.app).post(path).set("X-Actor", actor);
const bulk = (key = "one", course = 101, actor = alice) =>
  post("/api/courses/" + course + "/issue", actor).set("Idempotency-Key", key);
const count = (table: string) =>
  ctx.db.prepare("SELECT count(*) n FROM " + table).get()!.n;

it("A1 scopes every endpoint, including joins and writes", async () => {
  await request(ctx.app).get(base).expect(401);
  await get("", "unknown").expect(401);
  expect(
    (await get("?tenant=East", bob)).body.rows.map((r: any) => r.serial),
  ).toEqual(["WEST-001"]);
  expect((await get("/export?tenant=East", bob)).text).not.toContain(
    "EAST-001",
  );
  expect((await get("?q=EAST-001", bob)).body.total).toBe(0);
  await get("/100", bob).expect(404);
  await post(base + "/100/revoke", bob).expect(404);
  await bulk("one", 101, bob).expect(404);
  expect([
    count("certificates"),
    count("audit_events"),
    count("bulk_operations"),
  ]).toEqual([2, 2, 0]);
  expect(() =>
    ctx.db.exec("INSERT INTO enrollments VALUES ('West',101,200,1)"),
  ).toThrow(/FOREIGN KEY/);
  await bulk("one", 201, bob).expect(200);
  await bulk().expect(200);
});

it("A2 replays one outcome across concurrent requests and restart", async () => {
  const results = await Promise.all(
    Array.from({ length: 10 }, () => bulk().expect(200)),
  );
  for (const r of results) expect(r.body).toEqual(results[0].body);
  ctx.db.close();
  ctx = createApp(file);
  expect((await bulk()).body).toEqual(results[0].body);
  expect([
    count("certificates"),
    count("audit_events"),
    count("bulk_operations"),
  ]).toEqual([4, 4, 1]);
});

it("A3 rejects changed input and preserves the original result", async () => {
  const original = await bulk();
  await bulk("one", 102).expect(409);
  await bulk().send({ extra: true }).expect(409);
  expect((await bulk()).body).toEqual(original.body);
  expect(count("bulk_operations")).toBe(1);
});

it("A4 issues only eligible learners even with different operation keys", async () => {
  const runs = await Promise.all([bulk(), bulk("two")]);
  const results = runs.flatMap((r) => r.body.outcomes);
  expect(
    results.filter((r) => r.outcome === "issued").map((r) => r.name),
  ).toEqual(["Robin Park", "Casey Chen"]);
  expect(results).toContainEqual(
    expect.objectContaining({ name: "Sam Taylor", reason: "Incomplete" }),
  );
  expect(results).toContainEqual(
    expect.objectContaining({ name: "Alex Lee", reason: "Already certified" }),
  );
  expect(count("audit_events")).toBe(4);
});

it("A5 uses city time and the local calendar date in list, detail and CSV", async () => {
  for (const [actor, id, time] of [
    [alice, "100", "2026-01-11 00:30"],
    [bob, "200", "2026-01-10 21:30"],
  ]) {
    expect((await get("/" + id, actor)).body.localTime).toBe(time);
    expect((await get("", actor)).body.rows[0].localTime).toBe(time);
    expect((await get("/export", actor)).text).toContain(time.slice(0, 10));
  }
});
it("A7 revokes once, including repeated and competing requests", async () => {
  await Promise.all(
    Array.from({ length: 5 }, () =>
      post(base + "/100/revoke").expect(200, { status: "REVOKED" }),
    ),
  );
  await post(base + "/100/revoke").expect(200);
  expect(count("audit_events")).toBe(3);
  expect((await get("/100")).body.status).toBe("REVOKED");
});
it("rolls back issuance and operation state if the audit fails", () => {
  ctx.db.exec(
    "CREATE TRIGGER fail BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'audit failed'); END",
  );
  expect(() =>
    issue(
      ctx.db,
      { tenant: "East", zone: "Australia/Sydney", email: alice },
      101,
      "failure",
    ),
  ).toThrow(/audit failed/);
  expect([
    count("certificates"),
    count("audit_events"),
    count("bulk_operations"),
  ]).toEqual([2, 2, 0]);
});

it("A2 independent processes race on the same SQLite operation", async () => {
  const children = [1, 2].map(() =>
    fork("tests/writer.ts", [file], { execArgv: ["--import", "tsx"] }),
  );
  try {
    await Promise.all(children.map((child) => once(child, "message")));
    const replies = children.map((child) => once(child, "message"));
    for (const child of children) child.send("start");
    const [[first], [second]] = await Promise.all(replies);
    expect(first.status).toBe(200);
    expect(second).toEqual(first);
    expect([
      count("certificates"),
      count("audit_events"),
      count("bulk_operations"),
    ]).toEqual([4, 4, 1]);
  } finally {
    for (const child of children) child.kill();
  }
}, 15000);

it("A5 sorts by calendar date with ID ties even when UTC order differs", async () => {
  ctx.db
    .exec(`INSERT INTO certificates(id,tenant,course,learner,serial,issued_at,local_date)
 VALUES (300,'East',101,101,'Later ID','2026-01-10T13:05:00Z','2026-01-11'),
 (301,'East',101,103,'Previous day','2026-01-10T12:59:00Z','2026-01-10')`);
  expect(
    (await get("?sort=date&dir=asc")).body.rows.map(
      (r: { id: number }) => r.id,
    ),
  ).toEqual([301, 100, 300]);
  const csv = (await get("/export?sort=date&dir=asc")).text;
  expect(csv.indexOf("Previous day")).toBeLessThan(csv.indexOf("EAST-001"));
  expect(csv.indexOf("EAST-001")).toBeLessThan(csv.indexOf("Later ID"));
});
