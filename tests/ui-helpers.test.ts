import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parseColor } from "../src/lib/theme.ts";
import { dueLabel, formatDate, plural, updatedLabel } from "../src/lib/format.ts";
import { previewSchedule } from "../src/lib/schedule.ts";
import { ApiError, req, statusMessage } from "../src/lib/api.ts";
import { ErrorState } from "../src/components/PageState.tsx";
import { HealthLabel, KindBadge } from "../src/components/Badges.tsx";
import { Menu } from "../src/components/Menu.tsx";

test("parseColor treats transparent colours as unknown instead of black", () => {
  assert.equal(parseColor("rgba(0, 0, 0, 0)"), null);
  assert.equal(parseColor("rgb(0 0 0 / 0)"), null);
  assert.equal(parseColor("transparent"), null);
  assert.equal(parseColor(""), null);
  assert.deepEqual(parseColor("rgba(13, 17, 23, 1)"), [13, 17, 23]);
  assert.deepEqual(parseColor("rgb(255, 255, 255)"), [255, 255, 255]);
  assert.deepEqual(parseColor("#0d1117"), [13, 17, 23]);
  assert.deepEqual(parseColor("#fff"), [255, 255, 255]);
});

test("dueLabel gives due today its own tone, separate from overdue", () => {
  const iso = (offset: number) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  assert.deepEqual(dueLabel(iso(0)), { text: "Due today", tone: "today" });
  assert.deepEqual(dueLabel(iso(-2)), { text: "2d overdue", tone: "overdue" });
  assert.deepEqual(dueLabel(iso(1)), { text: "Due tomorrow", tone: "soon" });
  assert.equal(dueLabel(undefined), null);
});

test("updatedLabel and plural read as plain sentences", () => {
  assert.equal(updatedLabel(undefined), "Not refreshed yet");
  assert.match(updatedLabel(new Date().toISOString()), /^Updated just now$/);
  assert.equal(plural(1, "project"), "1 project");
  assert.equal(plural(3, "project"), "3 projects");
});

test("API failures carry their status and a plain-language message", async () => {
  assert.match(statusMessage(0), /Can't reach the Project Intel server/);
  assert.match(statusMessage(503), /server hit an error/);
  assert.doesNotMatch(statusMessage(500), /HTTP/);

  vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new TypeError("Failed to fetch"));
  const offline = await req("GET", "/api/projects").catch((e: unknown) => e);
  assert.ok(offline instanceof ApiError);
  assert.equal(offline.status, 0);
  assert.match(offline.message, /^Can't reach the Project Intel server\..*\(Failed to fetch\)$/);

  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("{}", { status: 500 }));
  const failed = await req("GET", "/api/projects").catch((e: unknown) => e);
  assert.ok(failed instanceof ApiError);
  assert.equal(failed.status, 500);
  assert.equal(failed.message, statusMessage(500));

  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({ error: "project not found" }, { status: 404 }));
  const missing = await req("GET", "/api/project/x").catch((e: unknown) => e);
  assert.ok(missing instanceof ApiError);
  assert.equal(missing.status, 404);
  assert.equal(missing.message, "project not found");
});

test("error state names what failed and offers a retry", () => {
  const html = renderToStaticMarkup(createElement(ErrorState, { title: "Couldn't load", error: new Error("boom"), onRetry: () => {} }));
  assert.match(html, /role="alert"/);
  assert.match(html, /Couldn&#x27;t load/);
  assert.match(html, /boom/);
  assert.match(html, /Try again/);
});

test("health is spelled out in words, not only a colour", () => {
  const html = renderToStaticMarkup(createElement(HealthLabel, { h: "red" }));
  assert.match(html, /At risk/);
  assert.match(html, /Health: /);
});

test("formatDate shows one format for dates, keeps the year only when it differs, and leaves other text alone", () => {
  const now = new Date(2026, 11, 20);
  const thisYear = formatDate("2026-12-18", now);
  assert.match(thisYear, /18/);
  assert.doesNotMatch(thisYear, /2026/);
  assert.match(formatDate("2025-03-04", now), /2025/);
  assert.match(formatDate("2026-12-18T14:30:00Z", now), /\d{1,2}:\d{2}/);
  assert.equal(formatDate("last Tuesday", now), "last Tuesday");
  // A named zone shows the time there, with its abbreviation.
  const ny = formatDate("2026-12-22T14:00:00Z", now, "America/New_York");
  assert.match(ny, /9:00/);
  assert.match(ny, /EST|GMT-5/);
  // In Auckland, 14:00 UTC on Dec 31 is already Jan 1 of next year, so the year shows.
  assert.match(formatDate("2026-12-31T14:00:00Z", now, "Pacific/Auckland"), /2027/);
  assert.equal(formatDate(undefined, now), "");
});

test("previewSchedule checks the schedule like the server and lists the next runs", () => {
  const now = new Date("2026-12-21T12:00:00Z");
  const ok = previewSchedule("0 9 * * 1-5", "UTC", 3, now);
  assert.ok(ok.ok);
  assert.deepEqual(ok.runs.map((r) => new Date(r).toISOString()), ["2026-12-22T09:00:00.000Z", "2026-12-23T09:00:00.000Z", "2026-12-24T09:00:00.000Z"]);
  const fields = previewSchedule("0 9 * *", "UTC", 3, now);
  assert.ok(!fields.ok && /five fields/.test(fields.error));
  const zone = previewSchedule("0 9 * * *", "Mars/Olympus", 3, now);
  assert.ok(!zone.ok && /isn't a timezone/.test(zone.error));
  const empty = previewSchedule("0 9 * * *", " ", 3, now);
  assert.ok(!empty.ok && /timezone/.test(empty.error));
});

test("kinds are named in words, and menus start closed with the right ARIA", () => {
  assert.match(renderToStaticMarkup(createElement(KindBadge, { kind: "risk" })), /Risk/);
  const html = renderToStaticMarkup(createElement(Menu, {
    label: "Snooze: Ship it",
    icon: null,
    items: [{ label: "Snooze for 1 day", onSelect: () => {} }],
  }));
  assert.match(html, /aria-haspopup="menu"/);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /aria-label="Snooze: Ship it"/);
  assert.doesNotMatch(html, /role="menu"/);
});
