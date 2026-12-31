import { open } from "../server/db.ts";
import { issue } from "../server/write.ts";

const db = open(process.argv[2]);
process.send!("ready");
process.once("message", () => {
  try {
    const result = issue(
      db,
      { email: "alice@east.test", tenant: "East", zone: "Australia/Sydney" },
      101,
      "shared",
    );
    process.send!(result);
  } finally {
    db.close();
    process.disconnect();
  }
});
