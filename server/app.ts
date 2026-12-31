import express, { type ErrorRequestHandler } from "express";
import { open } from "./db.ts";
import { readQuery, detail, list, download } from "./read.ts";
import { issue, revoke, type Actor } from "./write.ts";

export function createApp(file: string) {
  const app = express(),
    db = open(file);
  app.use(express.json({ limit: "8kb" }));
  app.use("/api", (req, res, next) => {
    const actor = db
      .prepare(
        "SELECT email,tenant,zone FROM admins JOIN tenants ON tenant=tenants.id WHERE email=?",
      )
      .get(req.get("X-Actor") ?? "");
    if (!actor) return res.status(401).json({ error: "Unknown actor" });
    res.locals.actor = actor;
    next();
  });
  app.get("/api/courses", (_req, res) => {
    res.json(
      db
        .prepare("SELECT id,title FROM courses WHERE tenant=? ORDER BY id")
        .all(res.locals.actor.tenant),
    );
  });
  app.get(
    ["/api/certificates", "/api/certificates/export"],
    async (req, res) => {
      const { tenant, zone } = res.locals.actor;
      const query = readQuery(req, tenant);
      if (!query)
        return res.status(400).json({ error: "Invalid search or sort" });
      if (req.path.endsWith("/export")) return download(file, query, res);
      const page = Number(req.query.page ?? 1);
      if (!Number.isSafeInteger(page) || page < 1 || page > 1e8)
        return res.status(400).json({ error: "Invalid page" });
      res.json(list(db, query, zone, page));
    },
  );
  app.get("/api/certificates/:id", (req, res) => {
    const { tenant, zone } = res.locals.actor;
    const row = detail(db, tenant, zone, req.params.id);
    if (!row) return res.status(404).json({ error: "Certificate not found" });
    res.json(row);
  });
  app.post("/api/certificates/:id/revoke", (req, res) => {
    const row = revoke(db, res.locals.actor, req.params.id);
    if (!row) return res.status(404).json({ error: "Certificate not found" });
    res.json(row);
  });
  app.post("/api/courses/:id/issue", (req, res) => {
    const key = req.get("Idempotency-Key")?.trim(),
      course = Number(req.params.id);
    const actor: Actor = res.locals.actor;
    if (!key || key.length > 128 || !Number.isSafeInteger(course) || course < 1)
      return res
        .status(400)
        .json({ error: "Valid course and idempotency key required" });
    if (
      req.body !== undefined &&
      (Array.isArray(req.body) || Object.keys(req.body).length)
    ) {
      const used = db
        .prepare(
          "SELECT 1 FROM bulk_operations WHERE tenant=? AND actor=? AND key=?",
        )
        .get(actor.tenant, actor.email, key);
      return res
        .status(used ? 409 : 400)
        .json({ error: "Unexpected payload for this operation" });
    }
    const result = issue(db, actor, course, key);
    res.status(result.status).json(result.data);
  });
  app.use(express.static("dist"));
  const onError: ErrorRequestHandler = (err, _req, res, next) => {
    if (res.headersSent || res.destroyed) return next(err);
    if (err.status === 400 || err.status === 413)
      return res.status(err.status).json({ error: "Invalid request body" });
    console.error(err);
    res.status(500).json({ error: "Operation failed. Retry the request." });
  };
  app.use(onError);
  return { app, db };
}
