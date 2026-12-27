import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { clientConfig } from "../src/setup.js";
import { register } from "../src/registration.js";

for (const format of ["json", "vscode"]) {
  test(`${format} upgrades and rollback preserve other servers and avoid backing up unrelated data`, t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp settings "));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const file = path.join(dir, "settings.json");
    const history = path.join(dir, "history");
    const key = format === "json" ? "mcpServers" : "servers";
    const other = { other: { command: "existing", env: { SAMPLE: "unrelated-value" } } };
    fs.writeFileSync(file, JSON.stringify({ [key]: other, theme: "dark" }));
    const load = () => JSON.parse(fs.readFileSync(file, "utf8"));
    const run = (op: string, entry = "one") => register(op, file, format, history, clientConfig("node", entry));
    run("connect");
    assert.match(run("connect"), /No changes/);
    run("connect", "two");
    assert.equal(load()[key]["bennett-lms"].args[0], "two");
    run("rollback");
    assert.equal(load()[key]["bennett-lms"].args[0], "one");
    run("disconnect");
    assert.deepEqual(load(), { [key]: other, theme: "dark" });
    run("rollback");
    assert.equal(load()[key]["bennett-lms"].args[0], "one");
    const backup = fs.readFileSync(path.join(history, fs.readdirSync(history)[0]), "utf8");
    assert.doesNotMatch(backup, /unrelated-value/);
    const edited = load();
    edited[key]["bennett-lms"].command = "custom";
    fs.writeFileSync(file, JSON.stringify(edited));
    for (const action of ["connect", "disconnect", "rollback"]) assert.throws(() => run(action), /edited/);
    assert.deepEqual(load(), edited);
  });
}

test("invalid or mismatched settings survive registration attempts unchanged", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-invalid-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "settings.json");
  for (const content of ["bad-json", "[]", '{"servers":{}}', '{"mcpServers":null}', '{"mcpServers":{"bennett-lms":{}}}']) {
    fs.writeFileSync(file, content);
    assert.throws(() => register("connect", file, "json", dir));
    assert.equal(fs.readFileSync(file, "utf8"), content);
  }
});
