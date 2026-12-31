import type { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { localTime, transaction } from "./db.ts";

export type Actor = { tenant: string; email: string; zone: string };
export function issue(
  db: DatabaseSync,
  { tenant, email, zone }: Actor,
  course: number,
  key: string,
) {
  return transaction(db, () => {
    // Course is the only supported input. Reject other body fields at the API boundary.
    const fingerprint = JSON.stringify({ course });
    const saved = db
      .prepare(
        "SELECT fingerprint,result FROM bulk_operations WHERE tenant=? AND actor=? AND key=?",
      )
      .get(tenant, email, key);
    if (saved)
      return saved.fingerprint === fingerprint
        ? { status: 200, data: JSON.parse(String(saved.result)) }
        : {
            status: 409,
            data: { error: "Key already used for another request" },
          };
    if (
      !db
        .prepare("SELECT 1 FROM courses WHERE tenant=? AND id=?")
        .get(tenant, course)
    )
      return { status: 404, data: { error: "Course not found" } };
    const learners = db
      .prepare(
        `SELECT l.name,l.id,e.completed,c.id AS existing
     FROM enrollments e JOIN learners l ON e.tenant=l.tenant AND e.learner=l.id
     LEFT JOIN certificates c ON e.tenant=c.tenant AND e.course=c.course AND e.learner=c.learner
     WHERE e.tenant=? AND e.course=? ORDER BY l.id`,
      )
      .all(tenant, course);
    const now = new Date().toISOString(),
      date = localTime(now, zone).slice(0, 10);
    const insert = db.prepare(
      "INSERT INTO certificates(tenant,course,learner,serial,issued_at,local_date) VALUES(?,?,?,?,?,?)",
    );
    const audit = db.prepare(
      "INSERT INTO audit_events VALUES (?,?,'ISSUE',?,?)",
    );
    const outcomes = learners.map(({ name, id, completed, existing }) => {
      if (!completed || existing)
        return {
          name,
          id,
          outcome: "skipped",
          reason: existing ? "Already certified" : "Incomplete",
        };
      const serial = randomUUID();
      db.exec("SAVEPOINT learner");
      try {
        const cert = insert.run(tenant, course, id, serial, now, date);
        audit.run(tenant, cert.lastInsertRowid, email, now);
        db.exec("RELEASE learner");
        return { name, id, outcome: "issued", serial };
      } catch (error) {
        db.exec("ROLLBACK TO learner; RELEASE learner");
        // Only a serial collision is local to this learner. Audit and storage failures abort the batch.
        if (
          error instanceof Error &&
          error.message.includes(
            "UNIQUE constraint failed: certificates.serial",
          )
        )
          return { name, id, outcome: "failed", reason: "Serial conflict" };
        throw error;
      }
    });
    const data = { operationId: randomUUID(), status: "completed", outcomes };
    db.prepare("INSERT INTO bulk_operations VALUES(?,?,?,?,?)").run(
      tenant,
      email,
      key,
      fingerprint,
      JSON.stringify(data),
    );
    return { status: 200, data };
  });
}

export function revoke(db: DatabaseSync, { tenant, email }: Actor, id: string) {
  return transaction(db, () => {
    const changed = db
      .prepare(
        "UPDATE certificates SET status='REVOKED' WHERE tenant=? AND id=? AND status='ACTIVE'",
      )
      .run(tenant, id);
    if (changed.changes)
      db.prepare("INSERT INTO audit_events VALUES (?,?,'REVOKE',?,?)").run(
        tenant,
        id,
        email,
        new Date().toISOString(),
      );
    return db
      .prepare("SELECT status FROM certificates WHERE tenant=? AND id=?")
      .get(tenant, id);
  });
}
