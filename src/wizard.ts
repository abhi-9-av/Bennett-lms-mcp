import { createInterface } from "node:readline/promises";
import path from "node:path";
import { clientConfig, formatConfig, verifySetup, type Format } from "./setup.js";
import { register } from "./registration.js";

type Ask = (prompt: string) => Promise<string>;

export async function chooseClient(ask: Ask): Promise<Format | "plugin" | "cancel"> {
  const choices = ["json", "vscode", "codex", "plugin"] as const;
  for (;;) {
    const input = (await ask(
      "\nChoose your client\n  1  Standard MCP JSON\n  2  VS Code\n  3  Codex\n  4  Local Agent Plugin\n  Q  Cancel\nChoice [1] > "
    )).trim().toLowerCase();
    if (input === "q") return "cancel";
    if (!input) return "json";
    if (/^[1-4]$/.test(input)) return choices[Number(input) - 1];
  }
}

export async function registrationTarget(ask: Ask): Promise<string | undefined> {
  const input = (await ask(
    "Press Enter to print settings, or enter the full path to a personal JSON file to update > "
  )).trim();
  if (!input) return;
  if (!path.isAbsolute(input) || path.extname(input).toLowerCase() !== ".json") {
    throw new Error("Enter an absolute JSON file path or leave the field blank.");
  }
  const ok = await ask(`Update the Bennett entry and reformat ${input}? Type yes to continue [no] > `);
  return ok.trim().toLowerCase() === "yes" ? input : undefined;
}

export async function wizard() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error("The wizard needs a terminal. Use --setup json, vscode or codex for unattended setup.");
  }
  const ui = createInterface({ input: process.stdin, output: process.stderr });
  const ask: Ask = prompt => ui.question(prompt);
  try {
    const format = await chooseClient(ask);
    if (format === "cancel") return;
    if (!await verifySetup()) return;
    if (format === "plugin") {
      console.error("Open the prepared folder containing plugin.json in a compatible local plugin client. Keep Node on the client PATH.");
    } else {
      const target = format === "codex" ? undefined : await registrationTarget(ask);
      if (target) console.error(register("connect", target, format));
      else {
        console.error(format === "codex"
          ? "Merge this block into your personal Codex config.toml. Keep paths private."
          : "Merge this entry into your client settings. Keep paths private.");
        console.log(formatConfig(clientConfig(), format));
      }
    }
    console.error("Restart your client and ask for lms_open_login. Sign in only in the browser.");
  } finally {
    ui.close();
  }
}
