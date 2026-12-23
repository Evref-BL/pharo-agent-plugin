#!/usr/bin/env node
// The plugin's Pharo skills are MCP's, copied from the pharo-mcp release it
// pins, so that a session gets the guidance written for the MCP its images
// hold. Run after moving that pin: the copies are committed, since a host
// reads a plugin's skills from its files, and test/skills.test.js fails while
// they differ from what this writes.
//
// MCP's guide, `pharo.AGENTS.md`, is not made a skill: its rules are in the
// tools' descriptions and answers, and in PLexus's instructions, which reach a
// session without a skill to open.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { templateDirectory } from "@evref-bl/pharo-mcp";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

/** The skills this repository writes itself; every other directory of plugin/skills/ is built. */
export const ownSkills = ["pharo-feedback", "pharo-tools-missing"];

/**
 * Writes each of pharo-mcp's `pharo-skills` into `skillsDirectory` as it is.
 * Every directory that is not one of `ownSkills` is replaced.
 */
export function buildSkills(templates, skillsDirectory) {
  fs.mkdirSync(skillsDirectory, { recursive: true });
  for (const entry of fs.readdirSync(skillsDirectory, { withFileTypes: true })) {
    if (entry.isDirectory() && !ownSkills.includes(entry.name)) {
      fs.rmSync(path.join(skillsDirectory, entry.name), { recursive: true, force: true });
    }
  }
  const skills = path.join(templates, "pharo-skills");
  for (const name of fs.readdirSync(skills)) {
    fs.cpSync(path.join(skills, name), path.join(skillsDirectory, name), { recursive: true });
  }
}

/** The templates of the pharo-mcp release the plugin pins, where that release says they are. */
export const pinnedTemplates = templateDirectory();

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  buildSkills(pinnedTemplates, path.join(root, "plugin", "skills"));
}
