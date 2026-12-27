import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const read = file => JSON.parse(fs.readFileSync(file, "utf8"));
const pkg = read("package.json");
const lock = read("package-lock.json");
const root = ".release";
fs.mkdirSync(root, { recursive: true });
const out = fs.mkdtempSync(path.resolve(root, "desktop-"));
const folder = path.join(out, `${pkg.name}-${pkg.version}`);
function write(file, text, mode = 0o644) {
  const dest = path.join(folder, file);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, text, { mode, flag: "wx" });
}

for (const file of [...pkg.files, "README.md", "scripts/setup.mjs"]) {
  assert.ok(!path.isAbsolute(file) && !file.split(/[\\/]/).includes(".."));
  assert.ok(fs.lstatSync(file).isFile());
  write(file, fs.readFileSync(file));
}

// Keep the lockfile intact so npm ci verifies every runtime dependency.
pkg.scripts = { start: pkg.scripts.start, setup: pkg.scripts.setup, doctor: pkg.scripts.doctor, config: pkg.scripts.config };
pkg.private = true;
pkg.bennettDesktop = true;
delete pkg.devDependencies;
delete pkg.files;
assert.equal(pkg.version, lock.version);
write("package.json", JSON.stringify(pkg, null, 2) + "\n");
write("package-lock.json", JSON.stringify(lock, null, 2) + "\n");

write("Setup.command", [
  "#!/bin/sh", 'cd "$(dirname "$0")" || exit 1',
  'if ! command -v npm >/dev/null 2>&1; then echo "Install Node.js and npm first."; exit 1; fi',
  "npm run setup", "result=$?", 'echo "Press Enter to close."', "read -r reply", 'exit "$result"', "",
].join("\n"), 0o755);
write("Setup.cmd", [
  "@echo off", 'cd /d "%~dp0" || exit /b 1', "where npm.cmd >nul 2>nul",
  "if errorlevel 1 (echo Install Node.js and npm first. & pause & exit /b 1)",
  "call npm.cmd run setup", "set result=%errorlevel%", "pause", "exit /b %result%", "",
].join("\r\n"));

console.log(`Built ${path.basename(folder)} in ${path.relative(".", out)}`);
if (process.argv.includes("--test")) {
  // Exercise the extracted files with a fresh install, outside the repository dependency tree.
  const testDir = fs.mkdtempSync(path.join((await import("node:os")).tmpdir(), "Study Folder "));
  try {
    fs.cpSync(folder, testDir, { recursive: true });
    const text = execFileSync(process.execPath, [
      process.env.npm_execpath, "run", "--silent", "setup", "--", "json",
    ], { encoding: "utf8", cwd: testDir, stdio: ["ignore", "pipe", "inherit"] });
    const launch = JSON.parse(text).mcpServers["bennett-lms"];
    assert.equal(launch.command, process.execPath);
    assert.equal(fs.realpathSync(launch.args[0]), fs.realpathSync(path.join(testDir, pkg.main)));
    assert.equal(fs.existsSync(path.join(testDir, "node_modules/typescript")), false);
    assert.equal(fs.existsSync(path.join(testDir, "src")), false);
    console.log("Verified portable setup without TypeScript or project sources.");
  } finally {
    fs.rmSync(testDir, { recursive: true, force: true, maxRetries: 4 });
  }
}

if (process.argv.includes("--archive")) {
  const { createHash } = await import("node:crypto");
  const stem = path.basename(folder);
  const zip = stem + "-desktop.zip";
  const tarball = stem + ".tgz";
  // No environment metadata, dependencies, student files or previous outputs.
  execFileSync("zip", ["-X", "-q", "-r", zip, stem], { cwd: out });
  execFileSync(process.execPath, [
    process.env.npm_execpath, "pack", "--silent", "--ignore-scripts", "--pack-destination", out,
  ]);
  const hashes = [zip, tarball].map(file => {
    const hash = createHash("sha256").update(fs.readFileSync(path.join(out, file))).digest("hex");
    return `${hash}  ${file}\n`;
  });
  fs.writeFileSync(path.join(out, "SHA256SUMS"), hashes.join(""));
  console.log(`Release files saved in ${path.relative(".", out)}`);
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `directory=${path.relative(".", out)}\n`);
  }
}
