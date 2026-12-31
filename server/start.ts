import { createApp } from "./app.ts";
import { existsSync } from "node:fs";
const large = process.argv.includes("--large");
const file = large ? "data/large.sqlite" : "data/demo.sqlite";
if (large && !existsSync(file)) throw new Error("Run npm run seed:large first");
const port = Number(process.env.PORT ?? (large ? 3001 : 3000));
createApp(file).app.listen(port, "127.0.0.1", () =>
  console.log("Certificate console at http://127.0.0.1:" + port),
);
