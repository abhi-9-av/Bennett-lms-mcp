import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import test from "node:test";

const root = new URL("../../", import.meta.url);
const json = (file: string) => JSON.parse(readFileSync(new URL(file, root), "utf8"));

test("CLI, plugin and configured MCP command agree with the package", () => {
  const manifest = json("package.json");
  const plugin = json("plugin.json");
  const command = json("mcp.json").mcpServers[plugin.name];
  assert.equal(command.type, "stdio");
  assert.equal(command.command, manifest.name);
  assert.equal(plugin.version, manifest.version);
  const entry = fileURLToPath(new URL(manifest.bin[command.command], root));
  assert.equal(execFileSync(process.execPath, [entry, "--version"], { encoding: "utf8" }).trim(), plugin.version);
});
