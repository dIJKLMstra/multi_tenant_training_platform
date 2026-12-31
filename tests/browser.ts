import { chromium } from "playwright-core";
import { createApp } from "../server/app.ts";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";

const dir = mkdtempSync(join(tmpdir(), "console-"));
const { app, db } = createApp(join(dir, "ui.sqlite"));
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("http://127.0.0.1:" + (server.address() as AddressInfo).port);
  await page.getByText("2026-01-11 00:30").waitFor();
  await page.getByText("Issue certificates").click();
  await page.getByText("Completed · 2 of 4 issued").waitFor();
  await page.getByText("3 certificates").waitFor();
  await page.getByLabel("Search certificates").fill("Robin");
  await page.getByText("1 certificate").waitFor();
  await page.getByRole("button", { name: "View" }).click();
  await page.getByRole("dialog").getByText("Robin Park").waitFor();
  page.once("dialog", (d) => d.accept());
  await page.getByText("Revoke certificate").click();
  await page.locator("tbody").getByText("REVOKED").waitFor();
  const download = page.waitForEvent("download");
  await page.getByText("Export CSV").click();
  const csv = readFileSync(await (await download).path(), "utf8");
  assert(csv.includes("Robin Park") && !csv.includes("Alex Lee"));
  await page.getByLabel("Actor").selectOption("bob@west.test");
  await page.getByText("2026-01-10 21:30").waitFor();
  assert(!(await page.locator("body").innerText()).includes("Robin Park"));
  await page.getByLabel("Search certificates").fill("EAST-001");
  await page.getByText("No certificates found.").waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Chrome passed issuance, search, detail, revocation, CSV, actor change and empty result.",
  );
} finally {
  await browser.close();
  server.close();
  db.close();
  rmSync(dir, { recursive: true });
}
