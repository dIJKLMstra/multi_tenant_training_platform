import { it, expect } from "vitest";
import { createApp } from "../server/app.ts";
import { seedLarge } from "../server/large.ts";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import type { AddressInfo } from "node:net";

it("A6 two stable, complete 100k CSVs and a concurrent filtered list", async () => {
  const dir = mkdtempSync(join(tmpdir(), "large-"));
  const { app, db } = createApp(join(dir, "large.sqlite"));
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    seedLarge(db);
    // A nonmatching East row makes an ignored search observable.
    db.exec(
      "INSERT INTO certificates(tenant,course,learner,serial,issued_at,local_date) VALUES('East',101,101,'EXCLUDED','2026-01-10T13:30:00Z','2026-01-11')",
    );
    const url =
      "http://127.0.0.1:" +
      (server.address() as AddressInfo).port +
      "/api/certificates";
    const query = "?q=lee&sort=name&dir=asc";
    const headers = { "X-Actor": "alice@east.test" };
    const expected = [
      "Learner name,Course title,Serial number,Issue date",
      '"Alex Lee","Safety 101","EAST-001","2026-01-11"',
    ];
    for (let group = 0; group < 100; group++) {
      for (let i = group || 100; i < 100000; i += 100) {
        expected.push(
          '"Lee ' +
            String(group).padStart(2, "0") +
            '","Safety 101","LOAD-' +
            i +
            '","2026-01-11"',
        );
      }
    }
    const target = expected.join("\r\n") + "\r\n";
    for (let run = 1; run <= 2; run++) {
      const start = performance.now();
      const response = await fetch(url + "/export" + query, { headers });
      expect(response.status).toBe(200);
      if (run === 1) {
        const before = performance.now();
        const list = await fetch(url + query + "&page=2", { headers });
        expect(list.status).toBe(200);
        const data = await list.json();
        expect(data.total).toBe(100000);
        expect(data.rows[0].serial).toBe("LOAD-2000");
        console.log(
          "Concurrent list (ms)",
          Math.round(performance.now() - before),
        );
      }
      const body = await response.text();
      const elapsed = performance.now() - start;
      console.log("Export", run, "100,000 rows (ms)", Math.round(elapsed));
      expect(elapsed).toBeLessThan(60000);
      expect(body.length).toBe(target.length);
      expect(body === target).toBe(true);
    }
  } finally {
    server.close();
    db.close();
    rmSync(dir, { recursive: true });
  }
}, 150000);
