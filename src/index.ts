#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { LmsBrowserManager } from "./browser.js";
import { loadConfig } from "./config.js";
import { createBennettLmsServer } from "./server.js";

async function main() {
  const config = loadConfig();
  const browserManager = new LmsBrowserManager(config);
  const server = createBennettLmsServer(browserManager, config);
  const transport = new StdioServerTransport();

  let shuttingDown = false;
  const shutdown = async (exitCode = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    await browserManager.close().catch(() => {});
    await server.close().catch(() => {});
    process.exit(exitCode);
  };

  process.on("SIGINT", () => {
    void shutdown(0);
  });
  process.on("SIGTERM", () => {
    void shutdown(0);
  });
  process.stdin.on("close", () => {
    void shutdown(0);
  });
  server.server.onclose = () => {
    void shutdown(0);
  };

  await server.connect(transport);
  console.error(`bennett-lms-mcp listening on stdio (baseUrl=${config.baseUrl})`);
}

main().catch((err) => {
  console.error("Fatal error in bennett-lms-mcp:", err);
  process.exit(1);
});
