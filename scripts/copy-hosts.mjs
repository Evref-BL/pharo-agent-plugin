#!/usr/bin/env node
// The hosts the installer writes for, and the editor that adds its server
// entry to a host's file, are MCP's, copied from the pharo-mcp release the
// plugin pins, as its skills are, so that the installer runs on its own
// package alone. Run after moving that pin: the copies are committed, and
// test/install.test.js fails while one differs from the pinned module.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

/**
 * Each module of the pharo-mcp release the plugin pins that the installer
 * runs, where that release says it is, and the installer's copy of it, side
 * by side in src as they are in the release.
 */
export const copies = ["hosts", "host-config"].map((name) => ({
  pinned: fileURLToPath(import.meta.resolve(`@evref-bl/pharo-mcp/${name}`)),
  copied: path.join(root, "src", `${name}.js`),
}));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const { pinned, copied } of copies) {
    fs.copyFileSync(pinned, copied);
  }
}
