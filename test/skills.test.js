import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { buildSkills, ownSkills, pinnedTemplates } from "../scripts/build-skills.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Every file under a directory, with its content and whether it runs; not the one Finder leaves in each folder it shows. */
function filesOf(directory) {
  return fs
    .readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== ".DS_Store")
    .map((entry) => {
      const file = path.join(entry.parentPath, entry.name);
      return {
        file: path.relative(directory, file).split(path.sep).join("/"),
        content: fs.readFileSync(file, "utf8"),
        runs: process.platform === "win32" || (fs.statSync(file).mode & 0o111) !== 0,
      };
    })
    .sort((left, right) => left.file.localeCompare(right.file));
}

test("the skills are the pinned pharo-mcp's, as npm run skills writes them", () => {
  const built = fs.mkdtempSync(path.join(os.tmpdir(), "pharo-agent-skills-"));
  try {
    for (const own of ownSkills) {
      fs.cpSync(path.join(root, "plugin", "skills", own), path.join(built, own), { recursive: true });
    }
    buildSkills(pinnedTemplates, built);
    assert.deepEqual(filesOf(path.join(root, "plugin", "skills")), filesOf(built), "run npm run skills and commit what it writes");
  } finally {
    fs.rmSync(built, { recursive: true, force: true });
  }
});

test("the built skills are the release's own, and its guide is not one of them", () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pharo-agent-skills-"));
  try {
    const templates = path.join(scratch, "templates");
    fs.mkdirSync(path.join(templates, "pharo-skills", "pharo-coding"), { recursive: true });
    fs.writeFileSync(path.join(templates, "pharo-skills", "pharo-coding", "SKILL.md"), "---\nname: pharo-coding\n---\n");
    fs.writeFileSync(path.join(templates, "pharo.AGENTS.md"), "# Guide\n");
    const skills = path.join(scratch, "skills");
    fs.mkdirSync(path.join(skills, "pharo-guide"), { recursive: true });

    buildSkills(templates, skills);

    assert.deepEqual(fs.readdirSync(skills), ["pharo-coding"]);
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
});

test("every skill has the name of its directory", () => {
  const skills = fs.readdirSync(path.join(root, "plugin", "skills"), { withFileTypes: true }).filter((entry) => entry.isDirectory());
  for (const { name } of skills) {
    const skill = fs.readFileSync(path.join(root, "plugin", "skills", name, "SKILL.md"), "utf8");
    assert.match(skill, new RegExp(`^---\\nname: ${name}\\ndescription: \\S`), name);
  }
});

