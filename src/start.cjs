#!/usr/bin/env node
// In a project that installs npm's `node` package, `npx` runs this on that
// Node, which may be too old for `cli.js`. npm names the Node it runs on itself
// in npm_node_execpath: the command moves to that one when it is new enough.
// This file must load on the old one, whatever its age: it is no module, names
// Node's own modules without `node:`, and uses no syntax that is new in Node.
"use strict";

const childProcess = require("child_process");
const path = require("path");

const oldest = require("../package.json").engines.node.replace(">=", "");

function supported(version) {
  const has = version.replace(/^v/, "").split(".").map(Number);
  const needs = oldest.split(".").map(Number);
  return has[0] > needs[0] || (has[0] === needs[0] && has[1] >= needs[1]);
}

/** The Node npm runs on, when the command can run on it. */
function nodeOfNpm() {
  const node = process.env.npm_node_execpath;
  if (!node) return undefined;
  const version = childProcess.spawnSync(node, ["-p", "process.version"], { encoding: "utf8", windowsHide: true }).stdout;
  return /^v\d+\.\d+/.test(version || "") && supported(version) ? node : undefined;
}

/** Runs this command on another Node, which the `npx` it runs finds first too, and ends as it ends. */
function runOn(node) {
  process.env.PATH = path.dirname(node) + path.delimiter + process.env.PATH;
  const child = childProcess.spawn(node, [__filename].concat(process.argv.slice(2)), { stdio: "inherit", windowsHide: true });
  const signals = ["SIGTERM", "SIGINT", "SIGHUP"];
  signals.forEach((signal) => {
    // On Windows, a console gives its Ctrl+C to the child too.
    process.on(signal, () => process.platform !== "win32" && child.kill(signal));
  });
  child.on("exit", (code, signal) => {
    if (signal === null) process.exit(code);
    signals.forEach((name) => process.removeAllListeners(name));
    process.kill(process.pid, signal);
  });
}

const node = supported(process.version) ? undefined : nodeOfNpm();
if (node) {
  runOn(node);
} else {
  if (!supported(process.version)) {
    console.error(`pharo-agent needs Node.js ${oldest} or later, and ${process.execPath} is ${process.version}.`);
  }
  require("./load.cjs");
}
