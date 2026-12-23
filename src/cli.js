#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { constants } from "node:os";
import { delimiter, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// In a project that installs npm's `node` package, `npx` runs this on that
// Node, which may be too old for `main.js`. npm names the Node it runs on
// itself in npm_node_execpath: the command moves to that one when it is new
// enough. This file must load on the old one: it imports nothing of ours, and
// uses no syntax that is new in Node.

const { engines } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const oldest = engines.node.replace(">=", "");

function supported(version) {
  const [major, minor] = version.replace(/^v/, "").split(".").map(Number);
  const [oldestMajor, oldestMinor] = oldest.split(".").map(Number);
  return major > oldestMajor || (major === oldestMajor && minor >= oldestMinor);
}

/** The Node npm runs on, when this can run on it. */
function nodeOfNpm() {
  const node = process.env.npm_node_execpath;
  if (!node) return undefined;
  const { stdout } = spawnSync(node, ["-p", "process.version"], { encoding: "utf8", windowsHide: true });
  return /^v\d+\.\d+/.test(stdout || "") && supported(stdout) ? node : undefined;
}

/** Runs this command on another Node, which the `npx` it runs finds first too, and ends as it ends. */
function runOn(node) {
  process.env.PATH = dirname(node) + delimiter + process.env.PATH;
  const child = spawn(node, [fileURLToPath(import.meta.url), ...process.argv.slice(2)], { stdio: "inherit", windowsHide: true });
  for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"]) {
    // On Windows, a console gives its Ctrl+C to the child too.
    process.on(signal, () => process.platform !== "win32" && child.kill(signal));
  }
  child.on("exit", (code, signal) => process.exit(signal ? 128 + constants.signals[signal] : code));
}

const node = supported(process.version) ? undefined : nodeOfNpm();
if (node) {
  runOn(node);
} else {
  if (!supported(process.version)) {
    console.error(`pharo-agent needs Node.js ${oldest} or later, and ${process.execPath} is ${process.version}.`);
  }
  import("./main.js").catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
