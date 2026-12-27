import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const pkg = JSON.parse(readFileSync(new URL("package.json", root), "utf8"));
const [major, minor, patch] = process.versions.node.split(".").map(Number);
const supported = major >= 26 ||
  (major === 24 && minor >= 15) ||
  (major === 22 && (minor > 22 || (minor === 22 && patch >= 2)));

function run(args) {
  execFileSync(process.execPath, args, { cwd: root, stdio: ["ignore", 2, 2] });
}

if (!supported) {
  console.error(`Node ${process.versions.node} is unsupported. Install Node 24.15+ in the 24.x line or Node 26+.`);
  process.exitCode = 1;
} else if (!process.env.npm_execpath) {
  console.error("Start setup with npm run setup in the project folder.");
  process.exitCode = 1;
} else {
  let step = "dependency installation";
  try {
    // The desktop download already contains JavaScript. Only a source checkout needs tsc.
    const install = pkg.bennettDesktop ? ["--omit=dev", "--ignore-scripts"] : ["--include=dev"];
    run([process.env.npm_execpath, "ci", ...install, "--no-fund", "--no-audit"]);
    if (!process.env.LMS_EXECUTABLE_PATH && !process.env.LMS_BROWSER_CHANNEL) {
      step = "Chromium installation";
      run([fileURLToPath(new URL("node_modules/playwright/cli.js", root)), "install", "chromium"]);
    }
    step = "local browser and MCP checks";
    const interactive = process.argv.length === 2 && process.stdin.isTTY && process.stdout.isTTY;
    const args = interactive ? ["--wizard"] : ["--setup", ...process.argv.slice(2)];
    execFileSync(process.execPath, [fileURLToPath(new URL(pkg.main, root)), ...args], {
      cwd: root, stdio: "inherit",
    });
  } catch {
    console.error(`Setup stopped during ${step}. Check the message above before retrying.`);
    process.exitCode = 1;
  }
}
