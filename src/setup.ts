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

export async function printConfig(verify: boolean) {
  const config = clientConfig();
  if (verify) {
    await checkBrowser(loadConfig());
    if (process.exitCode) return;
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
    console.error("Copy the JSON below into your MCP client. Keep these local paths private.");
  }
  console.log(JSON.stringify(config, null, 2));
}
