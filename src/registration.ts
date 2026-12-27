import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { clientConfig, formatConfig } from "./setup.js";

const name = "bennett-lms";
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function read(file: string): string | undefined {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return;
  if (!stat.isFile() || stat.nlink !== 1) throw new Error("Choose a regular, unlinked settings file.");
  return fs.readFileSync(file, "utf8");
}

function replace(file: string, contents: string, expected: string | undefined) {
  const temp = path.join(path.dirname(file), `.${randomUUID()}.tmp`);
  try {
    fs.writeFileSync(temp, contents, { mode: 0o600, flag: "wx" });
    if (read(file) !== expected) throw new Error("Settings changed during the update. Retry.");
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

function parse(text: string) {
  try {
    const data: unknown = JSON.parse(text);
    if (isRecord(data)) return data;
  } catch {
    // Never echo a parser error containing client credentials.
  }
  throw new Error("Expected a strict JSON object. Merge settings manually for JSON with comments.");
}

export function register(
  action: string, target: string, format = "json",
  history = path.join(os.homedir(), ".bennett-lms-mcp", "registrations"),
  config = clientConfig(),
) {
  if (!["connect", "disconnect", "rollback"].includes(action) || !target ||
      !["json", "vscode"].includes(format) || path.extname(target).toLowerCase() !== ".json") {
    throw new Error("Expected --connect, --disconnect or --rollback FILE.json [json|vscode].");
  }
  const file = path.resolve(target);
  const key = format === "vscode" ? "servers" : "mcpServers";
  const raw = read(file);
  const settings = parse(raw ?? "{}");
  const servers = settings[key] === undefined ? {} : settings[key];
  if (!isRecord(servers)) throw new Error("Expected a server map.");
  if (!(key in settings) && ("servers" in settings || "mcpServers" in settings)) {
    throw new Error("Client format mismatch. Check the selected format.");
  }
  const record = path.join(history, hash(JSON.stringify([file, key])) + ".json");
  const saved = read(record);
  const prior = saved === undefined ? undefined : parse(saved);
  const current = servers[name];
  if (current !== undefined && (!prior || !isDeepStrictEqual(prior.installed, current))) {
    throw new Error("Existing Bennett settings are unmanaged or edited. Merge manually.");
  }
  let next: unknown;
  if (action === "connect") {
    const generated = JSON.parse(formatConfig(config, format === "vscode" ? "vscode" : "json"));
    next = generated[key][name];
  } else if (action === "rollback") {
    if (!prior || !isDeepStrictEqual(current, prior.installed)) throw new Error("No matching registration to restore.");
    next = prior.previous;
  }
  if (isDeepStrictEqual(current, next)) return "No changes needed.";
  if (next === undefined) delete servers[name];
  else servers[name] = next;
  settings[key] = servers;

  // Store only our own entry. Never back up other servers or their credentials.
  fs.mkdirSync(history, { mode: 0o700, recursive: true });
  const update = JSON.stringify({ installed: next, previous: current });
  replace(record, update, saved);
  try {
    replace(file, JSON.stringify(settings, null, 2) + "\n", raw);
  } catch (error) {
    replace(record, saved ?? "{}", update);
    throw error;
  }
  return "Updated Bennett LMS settings. Restart the client.";
}
