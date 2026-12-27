import { readFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { clientConfig } from "../src/setup.js";

const root = new URL("../../", import.meta.url);
const json = (file: string) => JSON.parse(readFileSync(new URL(file, root), "utf8"));
const manifest = json("package.json");
const entry = fileURLToPath(new URL(manifest.bin[manifest.name], root));

test("local plugin starts the packaged server without a global npm command", async () => {
  const plugin = json("plugin.json");
  const command = json("mcp.json").mcpServers[plugin.name];
  assert.equal(command.type, "stdio");
  assert.equal(command.command, "node");
  assert.equal(plugin.version, manifest.version);
  const args = command.args.map((arg: string) => arg.replace("${PLUGIN_ROOT}", () => fileURLToPath(root)));
  assert.equal(path.normalize(args[0]), entry);
  assert.equal(execFileSync(process.execPath, [entry, "--version"], { encoding: "utf8" }).trim(), plugin.version);
  const client = new Client({ name: "plugin-test", version: "1" });
  try {
    await client.connect(new StdioClientTransport({ command: command.command, args, cwd: tmpdir(), stderr: "pipe" }));
    assert.equal(client.getServerVersion()?.version, plugin.version);
    assert.ok((await client.listTools()).tools.some(t => t.name === "lms_open_login"));
  } finally {
    await client.close();
  }
});

test("config output preserves paths, includes only browser overrides and needs no login", () => {
  const env = {
    ...process.env, LMS_EXECUTABLE_PATH: path.join(tmpdir(), "Example Browser", "app"),
    LMS_BROWSER_CHANNEL: "unused", LMS_PROFILE_DIR: "private-profile",
    LMS_STATE_FILE: "private-state", EXAMPLE_SECRET: "unrelated",
  };
  const result = execFileSync(process.execPath, [entry, "--config"], { env, cwd: tmpdir(), encoding: "utf8" });
  assert.deepEqual(JSON.parse(result), { mcpServers: { "bennett-lms": {
    command: process.execPath, args: [entry], env: { LMS_EXECUTABLE_PATH: env.LMS_EXECUTABLE_PATH },
  } } });
  for (const prefix of ["C:\\Program Files\\Example", "/opt/Study Folder", "/tmp/College (Δ)"]) {
    const config = clientConfig(prefix + "/node", prefix + "/index.js");
    const server = JSON.parse(JSON.stringify(config)).mcpServers["bennett-lms"];
    assert.equal(server.command, prefix + "/node");
    assert.deepEqual(server.args, [prefix + "/index.js"]);
  }
});

test("setup verifies the connection without touching a student's LMS folders", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "setup test "));
  try {
    const profile = path.join(dir, "profile");
    const env = { ...process.env, LMS_PROFILE_DIR: profile, LMS_BASE_URL: "http://127.0.0.1:1" };
    const run = spawnSync(process.execPath, [entry, "--setup"], { env, encoding: "utf8", timeout: 45000 });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(JSON.parse(run.stdout).mcpServers["bennett-lms"].args[0], entry);
    assert.match(run.stderr, /15 tools/);
    assert.equal(existsSync(profile), false);
    const bad = spawnSync(process.execPath, [entry, "--setup"], {
      env: { ...env, LMS_EXECUTABLE_PATH: path.join(dir, "missing-browser") },
      encoding: "utf8", timeout: 15000,
    });
    assert.equal(bad.status, 1);
    assert.equal(bad.stdout, "");
    assert.match(bad.stderr, /Chromium launch failed/);
    assert.equal(existsSync(profile), false);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
});

test("client-specific settings support VS Code stdio and Codex TOML", () => {
  const env = { ...process.env, LMS_EXECUTABLE_PATH: "", LMS_BROWSER_CHANNEL: "chrome" };
  const output = (format: string) => execFileSync(process.execPath, [entry, "--config", format],
    { env, encoding: "utf8", stdio: "pipe" });
  const standard = JSON.parse(output("json")).mcpServers["bennett-lms"];
  assert.deepEqual(JSON.parse(output("vscode")), { servers: { "bennett-lms": { type: "stdio", ...standard } } });
  assert.equal(output("codex").trim(), [
    "[mcp_servers.bennett-lms]", `command = ${JSON.stringify(process.execPath)}`,
    `args = ${JSON.stringify([entry])}`, "", "[mcp_servers.bennett-lms.env]", 'LMS_BROWSER_CHANNEL = "chrome"',
  ].join("\n"));
  assert.throws(() => output("unrecognized"));
});
