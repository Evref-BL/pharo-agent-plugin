import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { thisRelease } from "../src/install.js";

const start = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "start.cjs");
const missing = path.join(os.tmpdir(), "no-such-node");
const tooOld = /^pharo-agent needs Node\.js [\d.]+ or later, and .+ is v14\.21\.3\.\n/;

/** The command on this Node, which says it is `version`, with `npmNode` as the Node npm runs on. */
function run(t, version, npmNode, ...args) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "pharo-agent-start-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const says = path.join(directory, "says.cjs");
  fs.writeFileSync(says, `Object.defineProperty(process, "version", { value: ${JSON.stringify(version)} });`);
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^npm_node_execpath$/i.test(name)));
  // Only the first process loads says.cjs: one it starts has its true version.
  return spawnSync(process.execPath, ["--require", says, start, ...args], {
    env: { ...env, ...(npmNode && { npm_node_execpath: npmNode }) },
    encoding: "utf8",
  });
}

test("on a Node too old for it, the command runs on the Node npm runs on", (t) => {
  const { status, stdout, stderr } = run(t, "v14.21.3", process.execPath, "--version");
  assert.deepEqual([status, stdout.trim(), stderr], [0, thisRelease().version, ""]);
  const report = run(t, "v14.21.3", process.execPath, "report", "--help");
  assert.deepEqual([report.status, report.stderr], [0, ""]);
  assert.match(report.stdout, /^usage: pharo-agent report /);
  // It ends with the code of the command.
  const unknown = run(t, "v14.21.3", process.execPath, "no-such-command");
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /^pharo-agent: Unknown command/);
});

test("on a Node too old for it, with no better one, the command says which it needs", (t) => {
  for (const npmNode of [undefined, missing]) {
    assert.match(run(t, "v14.21.3", npmNode, "--version").stderr, tooOld);
  }
});

test("on a Node it supports, the command stays there", (t) => {
  const { status, stdout, stderr } = run(t, process.version, missing, "--version");
  assert.deepEqual([status, stdout.trim(), stderr], [0, thisRelease().version, ""]);
});

// npm publishes each Node as a package for each system. Apple's processors have none this old.
const system = `${process.platform === "win32" ? "win" : process.platform}-${process.arch}`;
for (const version of ["8.17.0", "12.16.3", "14.12.0"]) {
  test(`the command starts on Node ${version}, to move to npm's`, { skip: system === "darwin-arm64" && "no such Node" }, (t) => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "pharo-agent-node-"));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
    const windows = process.platform === "win32";
    const installed = spawnSync("npm", ["install", "--no-save", `node-${system}@${version}`], { cwd: directory, encoding: "utf8", shell: windows });
    assert.equal(installed.status, 0, installed.stderr);
    const old = path.join(directory, "node_modules", `node-${system}`, "bin", windows ? "node.exe" : "node");
    const env = { ...process.env, npm_node_execpath: process.execPath };
    const { status, stdout, stderr } = spawnSync(old, [start, "--version"], { env, encoding: "utf8" });
    assert.deepEqual([status, stdout.trim(), stderr], [0, thisRelease().version, ""]);
  });
}
