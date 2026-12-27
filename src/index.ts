#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { LmsBrowserManager } from "./browser.js";
import { loadConfig } from "./config.js";
import { createBennettLmsServer } from "./server.js";
import { checkBrowser } from "./doctor.js";
import { version } from "./version.js";

async function main() {
  if (process.argv[2] === "--version") return console.log(version);
  if (process.argv[2] === "--help") {
    return console.log("bennett-lms-mcp [--version | --doctor | --wizard | --setup [format] | --config [json|vscode|codex] | --connect/--disconnect/--rollback FILE.json [json|vscode] | --help]  Start without flags for stdio MCP.");
  }
  if (["--connect", "--disconnect", "--rollback"].includes(process.argv[2])) {
    const { register } = await import("./registration.js");
    if (process.argv.length > 5) throw new Error("Too many registration arguments.");
    return console.log(register(process.argv[2].slice(2), process.argv[3], process.argv[4]));
  }
  if (process.argv[2] === "--wizard") {
    const { wizard } = await import("./wizard.js");
    return wizard();
  }
  if (process.argv[2] === "--doctor") return checkBrowser(loadConfig());
  if (process.argv[2] === "--config" || process.argv[2] === "--setup") {
    const { printConfig, parseFormat } = await import("./setup.js");
    if (process.argv.length > 4) throw new Error("Expected a single client format.");
    return printConfig(process.argv[2] === "--setup", parseFormat(process.argv[3]));
  }
  if (process.argv.length > 2) {
    console.error("Unknown option. Run bennett-lms-mcp --help.");
    process.exitCode = 1;
    return;
  }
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
  console.error("bennett-lms-mcp listening on stdio");
}

main().catch((err) => {
  console.error("Fatal error in bennett-lms-mcp:", err);
  process.exit(1);
});
