import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

// Check the publishable archive, including npm's automatically included files.
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const output = execFileSync(process.execPath, [
  process.env.npm_execpath, "pack", "--dry-run", "--ignore-scripts", "--json",
], { encoding: "utf8" });
const [archive] = JSON.parse(output);
const expected = [...pkg.files, "package.json", "README.md"].sort();
assert.deepEqual(archive.files.map(file => file.path).sort(), expected);
for (const file of expected) {
  const contents = readFileSync(file, "utf8");
  const privateData = /(?:\/(?:Users|home)\/[^/\s]+\/|[a-z]:\\Users\\|[\w.+-]+@[\w.-]+\.[a-z]{2,}|-----BEGIN [^\n]*PRIVATE KEY|github_pat_|ghp_[a-z0-9]{20,}|MoodleSession=[^;\s]+)/i;
  assert.ok(!privateData.test(contents), `Review potential private data in ${file}`);
}
console.log(`Checked ${archive.files.length} package files for unexpected paths and common private data patterns.`);
