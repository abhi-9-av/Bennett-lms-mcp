import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { chooseClient, registrationTarget } from "../src/wizard.js";

function answers(...values: string[]) {
  return async () => {
    assert.ok(values.length, "unexpected extra question");
    return values.shift()!;
  };
}

test("wizard retries invalid input and supports cancelling or printing by default", async () => {
  assert.equal(await chooseClient(answers("x", "3")), "codex");
  assert.equal(await chooseClient(answers("")), "json");
  assert.equal(await chooseClient(answers("2")), "vscode");
  assert.equal(await chooseClient(answers("4")), "plugin");
  assert.equal(await chooseClient(answers("Q")), "cancel");
});

test("wizard requires a full file path and an explicit yes before editing", async () => {
  const file = path.resolve("Client Settings", "mcp.json");
  assert.equal(await registrationTarget(answers("")), undefined);
  assert.equal(await registrationTarget(answers(file, "")), undefined);
  assert.equal(await registrationTarget(answers(file, "YES")), file);
  await assert.rejects(registrationTarget(answers("relative.json")), /absolute/);
});
