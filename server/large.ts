import { open, transaction } from "./db.ts";
import type { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";

export function seedLarge(db: DatabaseSync) {
  transaction(db, () => {
    const learner = db.prepare("INSERT INTO learners VALUES('East',?,?)");
    const enroll = db.prepare("INSERT INTO enrollments VALUES('East',101,?,1)");
    const cert = db.prepare(
      "INSERT INTO certificates(id,tenant,course,learner,serial,issued_at,local_date) VALUES(?,'East',101,?,?,'2026-01-10T13:30:00Z','2026-01-11')",
    );
    const event = db.prepare(
      "INSERT INTO audit_events VALUES('East',?,'ISSUE','alice@east.test','2026-01-10T13:30:00Z')",
    );
    if (db.prepare("SELECT 1 FROM certificates WHERE serial='LOAD-1'").get())
      return;
    // Alex Lee plus 99,999 learners with deliberately repeated sort keys.
    for (let i = 1; i < 100000; i++) {
      const id = i + 1000;
      learner.run(id, "Lee " + String(i % 100).padStart(2, "0"));
      enroll.run(id);
      cert.run(id, id, "LOAD-" + i);
      event.run(id);
    }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = open("data/large.sqlite");
  try {
    seedLarge(db);
    console.log("Large database ready. Run npm run start:large.");
  } finally {
    db.close();
  }
}
