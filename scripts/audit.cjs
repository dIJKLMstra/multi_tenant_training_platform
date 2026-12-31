const { DatabaseSync } = require("node:sqlite");

const db = new DatabaseSync("data/demo.sqlite", { readOnly: true });
try {
  console.table(
    db
      .prepare("SELECT * FROM audit_events ORDER BY created_at, certificate")
      .all(),
  );
} finally {
  db.close();
}
