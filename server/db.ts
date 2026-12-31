import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

const clocks = new Map<string, Intl.DateTimeFormat>();
export function localTime(utc: string, zone: string) {
  if (!clocks.has(zone))
    clocks.set(
      zone,
      new Intl.DateTimeFormat("sv-SE", {
        timeZone: zone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }),
    );
  return clocks.get(zone)!.format(new Date(utc));
}

export function transaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const value = work();
    db.exec("COMMIT");
    return value;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function open(file: string) {
  mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA busy_timeout=5000;
    PRAGMA foreign_keys=ON;
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS tenants (
      id TEXT PRIMARY KEY, zone TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS admins (
      email TEXT PRIMARY KEY, tenant TEXT NOT NULL REFERENCES tenants,
      UNIQUE(tenant,email)
    );
    CREATE TABLE IF NOT EXISTS courses (
      tenant TEXT REFERENCES tenants, id INTEGER, title TEXT NOT NULL,
      PRIMARY KEY(tenant,id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS learners (
      tenant TEXT REFERENCES tenants, id INTEGER, name TEXT NOT NULL,
      PRIMARY KEY(tenant,id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS enrollments (
      tenant TEXT, course INTEGER, learner INTEGER, completed INTEGER NOT NULL,
      PRIMARY KEY(tenant,course,learner),
      FOREIGN KEY(tenant,course) REFERENCES courses,
      FOREIGN KEY(tenant,learner) REFERENCES learners
    ) STRICT;
    CREATE TABLE IF NOT EXISTS certificates (
      id INTEGER PRIMARY KEY, tenant TEXT NOT NULL, course INTEGER NOT NULL, learner INTEGER NOT NULL,
      serial TEXT UNIQUE NOT NULL, issued_at TEXT NOT NULL, local_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','REVOKED')),
      UNIQUE(tenant,course,learner), UNIQUE(tenant,id),
      FOREIGN KEY(tenant,course,learner) REFERENCES enrollments
    ) STRICT;
    CREATE INDEX IF NOT EXISTS by_date ON certificates(tenant,local_date,id);
    CREATE TABLE IF NOT EXISTS audit_events (
      tenant TEXT, certificate INTEGER, action TEXT CHECK(action IN ('ISSUE','REVOKE')),
      actor TEXT NOT NULL, created_at TEXT NOT NULL,
      PRIMARY KEY(tenant,certificate,action),
      FOREIGN KEY(tenant,certificate) REFERENCES certificates(tenant,id),
      FOREIGN KEY(tenant,actor) REFERENCES admins(tenant,email)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS bulk_operations (
      tenant TEXT, actor TEXT, key TEXT, fingerprint TEXT NOT NULL, result TEXT NOT NULL,
      PRIMARY KEY(tenant,actor,key),
      FOREIGN KEY(tenant,actor) REFERENCES admins(tenant,email)
    ) STRICT;
  `);
  transaction(db, () => {
    if (db.prepare("SELECT 1 FROM tenants").get()) return;
    for (const [tenant, zone, actor, base] of [
      ["East", "Australia/Sydney", "alice@east.test", 100],
      ["West", "Australia/Perth", "bob@west.test", 200],
    ] as const) {
      db.prepare("INSERT INTO tenants VALUES (?,?)").run(tenant, zone);
      db.prepare("INSERT INTO admins VALUES (?,?)").run(actor, tenant);
      const course = base + 1;
      db.prepare("INSERT INTO courses VALUES (?,?,?), (?,?,?)").run(
        tenant,
        course,
        "Safety 101",
        tenant,
        base + 2,
        "First Aid",
      );
      const names = ["Alex Lee", "Robin Park", "Sam Taylor", "Casey Chen"];
      names.forEach((name, i) => {
        db.prepare("INSERT INTO learners VALUES (?,?,?)").run(
          tenant,
          base + i,
          name,
        );
        db.prepare("INSERT INTO enrollments VALUES (?,?,?,?)").run(
          tenant,
          course,
          base + i,
          Number(i !== 2),
        );
      });
      db.prepare("INSERT INTO enrollments VALUES (?,?,?,1)").run(
        tenant,
        base + 2,
        base,
      );
      const utc = "2026-01-10T13:30:00Z";
      db.prepare(
        "INSERT INTO certificates (id,tenant,course,learner,serial,issued_at,local_date) VALUES (?,?,?,?,?,?,?)",
      ).run(
        base,
        tenant,
        course,
        base,
        tenant.toUpperCase() + "-001",
        utc,
        localTime(utc, zone).slice(0, 10),
      );
      db.prepare("INSERT INTO audit_events VALUES (?,?,'ISSUE',?,?)").run(
        tenant,
        base,
        actor,
        utc,
      );
    }
  });
  return db;
}
