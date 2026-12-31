import { DatabaseSync } from "node:sqlite";
import { setImmediate } from "node:timers/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { Request, Response } from "express";
import { localTime } from "./db.ts";

const from = ` FROM certificates c
 JOIN learners l ON c.tenant=l.tenant AND c.learner=l.id
 JOIN courses k ON c.tenant=k.tenant AND c.course=k.id
 WHERE c.tenant=?`;
const fields =
  "SELECT c.id,c.serial,c.issued_at,c.local_date,c.status,l.name,k.title";
const sorts = {
  date: "c.local_date",
  name: "l.name",
  course: "k.title",
  serial: "c.serial",
  status: "c.status",
};

export function detail(
  db: DatabaseSync,
  tenant: string,
  zone: string,
  id: string,
) {
  const row = db.prepare(fields + from + " AND c.id=?").get(tenant, id);
  if (row) return { ...row, localTime: localTime(String(row.issued_at), zone) };
}

export function readQuery(req: Request, tenant: string) {
  const { q = "", sort = "date", dir = "desc" } = req.query;
  if (
    typeof q !== "string" ||
    typeof sort !== "string" ||
    !Object.hasOwn(sorts, sort) ||
    (dir !== "asc" && dir !== "desc")
  )
    return;
  const filter =
    from +
    (q
      ? " AND (instr(lower(l.name),lower(?)) OR instr(lower(c.serial),lower(?)))"
      : "");
  const params = q ? [tenant, q, q] : [tenant];
  const order =
    " ORDER BY " + sorts[sort as keyof typeof sorts] + " " + dir + ", c.id ASC";
  return {
    sql: fields + filter + order,
    count: "SELECT COUNT(*) AS total" + filter,
    params,
  };
}
type Query = NonNullable<ReturnType<typeof readQuery>>;

export function list(
  db: DatabaseSync,
  query: Query,
  zone: string,
  page: number,
) {
  const total = db.prepare(query.count).get(...query.params)!.total;
  const rows = db
    .prepare(query.sql + " LIMIT 20 OFFSET ?")
    .all(...query.params, 20 * (page - 1));
  return {
    total,
    rows: rows.map((row) => ({
      ...row,
      localTime: localTime(String(row.issued_at), zone),
    })),
  };
}

// Node 22.13 iterators can outlive the statement across asynchronous yields.
// Keep each statement reachable until its stream ends or the client disconnects.
const streamingStatements = new Set<ReturnType<DatabaseSync["prepare"]>>();
async function* csv(file: string, query: Query) {
  const reader = new DatabaseSync(file, { readOnly: true });
  let statement: ReturnType<DatabaseSync["prepare"]> | undefined;
  try {
    statement = reader.prepare(query.sql);
    streamingStatements.add(statement);
    yield "Learner name,Course title,Serial number,Issue date\r\n";
    let chunk = "",
      n = 0;
    for (const row of statement.iterate(...query.params)) {
      chunk +=
        [row.name, row.title, row.serial, row.local_date]
          .map((v) => '"' + String(v).replaceAll('"', '""') + '"')
          .join(",") + "\r\n";
      if (++n % 500 === 0) {
        yield chunk;
        chunk = "";
        await setImmediate();
      }
    }
    if (chunk) yield chunk;
  } finally {
    if (statement) streamingStatements.delete(statement);
    reader.close();
  }
}

export async function download(file: string, query: Query, res: Response) {
  res.attachment("certificates.csv").type("text/csv");
  await pipeline(Readable.from(csv(file, query)), res);
}
