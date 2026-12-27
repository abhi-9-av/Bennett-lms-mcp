import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { checkBrowser } from "./doctor.js";
import { loadConfig } from "./config.js";
import { version } from "./version.js";

export function clientConfig(command = process.execPath, entry = fileURLToPath(new URL("./index.js", import.meta.url))) {
  // Include only explicitly selected browser settings. Never copy the shell environment.
  const env: Record<string, string> = {};
  const executable = process.env.LMS_EXECUTABLE_PATH?.trim();
  const channel = process.env.LMS_BROWSER_CHANNEL?.trim();
  if (executable) env.LMS_EXECUTABLE_PATH = executable;
  else if (channel) env.LMS_BROWSER_CHANNEL = channel;

  const server = { command, args: [entry], ...(Object.keys(env).length ? { env } : {}) };
  return { mcpServers: { "bennett-lms": server } };
}

export const formats = ["json", "vscode", "codex"] as const;
export type Format = (typeof formats)[number];

export function parseFormat(value = "json"): Format {
  const format = formats.find(f => f === value);
  if (!format) throw new Error("Choose json, vscode or codex.");
  return format;
}

export function formatConfig(config: ReturnType<typeof clientConfig>, format: Format) {
  const server = config.mcpServers["bennett-lms"];
  if (format === "codex") {
    const lines = [
      "[mcp_servers.bennett-lms]",
      `command = ${JSON.stringify(server.command)}`,
      `args = ${JSON.stringify(server.args)}`,
    ];
    if (server.env) {
      lines.push("", "[mcp_servers.bennett-lms.env]");
      for (const [key, value] of Object.entries(server.env)) lines.push(`${key} = ${JSON.stringify(value)}`);
    }
    return lines.join("\n");
  }
  const data = format === "vscode" ? { servers: { "bennett-lms": { type: "stdio", ...server } } } : config;
  return JSON.stringify(data, null, 2);
}

export async function verifySetup() {
  const config = clientConfig();
  await checkBrowser(loadConfig());
  if (process.exitCode) return false;
  const client = new Client({ name: "bennett-setup", version });
  try {
    await client.connect(new StdioClientTransport({
      ...config.mcpServers["bennett-lms"], stderr: "ignore",
    }));
    const { tools } = await client.listTools();
    if (client.getServerVersion()?.version !== version || !tools.some(t => t.name === "lms_open_login")) {
      throw new Error("Unexpected MCP server response.");
    }
    console.error(`Verified Bennett LMS MCP ${version} with ${tools.length} tools.`);
  } finally {
    await client.close();
  }
  return true;
}

export async function printConfig(verify: boolean, format: Format = "json") {
  if (verify) {
    if (!await verifySetup()) return;
    console.error("Copy the configuration below into your MCP client. Keep these local paths private.");
  }
  console.log(formatConfig(clientConfig(), format));
}
