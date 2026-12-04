#!/usr/bin/env node
// The hosts the installer writes for are MCP's, copied from the pharo-mcp
// release the plugin pins, as its skills are, so that the installer runs on
// its own package alone. Run after moving that pin: the copy is committed,
// and test/install.test.js fails while it differs from the pinned module.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

/** The hosts module of the pharo-mcp release the plugin pins, where that release says it is. */
export const pinnedHosts = fileURLToPath(import.meta.resolve("@evref-bl/pharo-mcp/hosts"));

/** The installer's copy. */
export const copiedHosts = path.join(root, "src", "hosts.js");

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  fs.copyFileSync(pinnedHosts, copiedHosts);
}
