import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { studyPlan } from "./planner.js";

type Plan = Awaited<ReturnType<typeof studyPlan>>;

function utc(value: string | number) {
  return new Date(value).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
}

// Fold at 75 UTF-8 octets, including a continuation line's leading space.
function fold(line: string) {
  let length = 0;
  let result = "";
  for (const character of line) {
    const bytes = Buffer.byteLength(character);
    if (length + bytes > 75) {
      result += "\r\n ";
      length = 1;
    }
    length += bytes;
    result += character;
  }
  return result;
}

function escapeText(text: string) {
  return text.replace(/[\x00-\x1f\x7f]/g, " ").replace(/[\\,;]/g, "\\$&");
}

export function calendarText(items: Plan["agenda"], now: number) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Bennett LMS MCP//Study Plan//EN"];
  for (const item of items) {
    const key = [item.title, item.course, item.dueAt, item.eventType, item.url];
    const uid = createHash("sha256").update(JSON.stringify(key)).digest("hex");
    const summary = [item.course, item.title].filter(Boolean).join(" — ");
    lines.push("BEGIN:VEVENT", "UID:" + uid, "DTSTAMP:" + utc(now), "DTSTART:" + utc(item.dueAt),
      "SUMMARY:" + escapeText(summary), "CLASS:PRIVATE", "TRANSP:TRANSPARENT", "END:VEVENT");
  }
  return [...lines, "END:VCALENDAR", ""].map(fold).join("\r\n");
}

export function exportCalendar(plan: Plan, directory: string, now = Date.now()) {
  const upcoming = plan.agenda.filter(item => Date.parse(item.dueAt) >= now);
  const summary = {
    exported: upcoming.length, skippedPast: plan.agenda.length - upcoming.length,
    skippedSubmitted: plan.submitted.length, skippedAmbiguous: plan.review.length,
    from: plan.from, through: plan.through, warnings: plan.warnings,
  };
  if (!upcoming.length) return { ...summary, filename: null };
  const filename = `study-plan-${plan.from}-${randomUUID().slice(0, 8)}.ics`;
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(directory, filename), calendarText(upcoming, now), { flag: "wx", mode: 0o600 });
  return { ...summary, filename };
}
