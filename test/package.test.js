import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { defaultPharoMcpVersion } from "@evref-bl/plexus";
import { ownSkills } from "../scripts/build-skills.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
}

test("package and host manifests share the plugin identity", () => {
  const packageJson = readJson("package.json");
  const agentPlugin = readJson("plugin/plugin.json");
  const claudePlugin = readJson("plugin/.claude-plugin/plugin.json");
  const antigravityPlugin = readJson("plugin/.antigravity-plugin/plugin.json");

  assert.equal(packageJson.name, "@evref-bl/pharo-agent");
  assert.equal(packageJson.repository.url, "git+https://github.com/Evref-BL/pharo-agent-plugin.git");
  assert.equal(agentPlugin.name, "pharo-agent");
  assert.equal(claudePlugin.name, agentPlugin.name);
  assert.equal(claudePlugin.version, agentPlugin.version);
  assert.equal(antigravityPlugin.name, agentPlugin.name);
  assert.equal(antigravityPlugin.version, agentPlugin.version);
  assert.equal(packageJson.version, agentPlugin.version);
});

// The skills are MCP's for the images PLexus creates, so they come from the
// MCP release PLexus loads.
test("pins the pharo-mcp release PLexus loads into the images it creates", () => {
  assert.equal(readJson("package.json").devDependencies["@evref-bl/pharo-mcp"], defaultPharoMcpVersion);
});

// A release names the releases it was tested with, and the server's command
// names the PLexus release exactly. The installer needs none of them: npx
// fetches the installer and the timeline, which report runs and which has no
// dependencies of its own.
test("pins exact registry versions, of which the commands need only the timeline", () => {
  const packageJson = readJson("package.json");
  assert.deepEqual(Object.keys(packageJson.dependencies), ["@evref-bl/coding-agent-timeline"]);
  for (const [name, version] of Object.entries({ ...packageJson.dependencies, ...packageJson.devDependencies })) {
    assert.match(version, /^\d+\.\d+\.\d+$/, name);
  }
});

// The plugin's folder holds no package.json, so a host installs nothing into
// it: npx fetches the PLexus release package.json pins, and the project is the
// one Claude Code sets in the server's environment, named rather than
// expanded in its arguments.
test("runs the PLexus it pins, in the project Claude Code names", () => {
  const plexus = readJson("package.json").devDependencies["@evref-bl/plexus"];
  assert.equal(readJson("node_modules/@evref-bl/plexus/package.json").version, plexus);
  assert.deepEqual(readJson("plugin/.mcp.json"), {
    mcpServers: {
      pharo: {
        command: "npx",
        args: ["--yes", "--prefix=~//", "--location=global", "--global=false", `@evref-bl/plexus@${plexus}`, "mcp", "--project-env", "CLAUDE_PROJECT_DIR"],
      },
    },
  });
});

// Hosts that take the plugin as an Agent Plugin read mcp.json and start the
// server in the plugin's folder. VS Code's Copilot names its session's folder
// in COPILOT_SESSION_CWD; the others name none, and the server, finding the
// variable unset, learns the project from the host.
test("runs the PLexus it pins for Agent Plugins hosts, in the project Copilot names or one learned from the host", () => {
  const plexus = readJson("package.json").devDependencies["@evref-bl/plexus"];
  assert.deepEqual(readJson("plugin/mcp.json"), {
    $schema: "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
    mcpServers: {
      pharo: {
        type: "stdio",
        command: "npx",
        args: ["--yes", "--prefix=~//", "--location=global", "--global=false", `@evref-bl/plexus@${plexus}`, "mcp", "--project-env", "COPILOT_SESSION_CWD"],
      },
    },
  });
});

// Antigravity would take the Agent Plugin, whose server file cannot say how
// long a call may run: it stops one after 3 minutes. Its own manifest, which
// declares no schema, has it read mcp_config.json. It gives the project as
// MCP roots.
test("runs the PLexus it pins for Antigravity, with time for a long call", () => {
  const plexus = readJson("package.json").devDependencies["@evref-bl/plexus"];
  assert.equal(readJson("plugin/.antigravity-plugin/plugin.json").$schema, undefined);
  assert.deepEqual(readJson("plugin/mcp_config.json"), {
    mcpServers: {
      pharo: { command: "npx", args: ["--yes", "--prefix=~//", "--location=global", "--global=false", `@evref-bl/plexus@${plexus}`, "mcp"], timeoutSeconds: 1800 },
    },
  });
});

// The release workflow moves stable to a release once its tag exists, so the
// marketplace never names a tag not made yet, nor serves main.
test("the Claude Code marketplace installs the plugin's folder from stable", () => {
  const [plugin] = readJson(".claude-plugin/marketplace.json").plugins;
  assert.equal(plugin.name, "pharo-agent");
  assert.deepEqual(plugin.source, {
    source: "git-subdir",
    url: "https://github.com/Evref-BL/pharo-agent-plugin.git",
    path: "plugin",
    ref: "stable",
  });
});

test("the Codex marketplace exposes the plugin's folder", () => {
  const [plugin] = readJson(".agents/plugins/marketplace.json").plugins;
  assert.equal(plugin.name, "pharo-agent");
  assert.equal(plugin.source, "./plugin");
});

// A repository that keeps merged branches keeps every proposal's unless the
// merge deletes it, and a proposal per release would leave a failed one open
// beside the next, both moving the same pin. `gh pr merge --auto` returns
// before the merge and deletes nothing, so the step does once it is merged.
test("the timeline's pin moves on one branch, which the merge deletes", () => {
  const workflow = fs.readFileSync(path.join(root, ".github/workflows/update-timeline.yml"), "utf8");
  assert.deepEqual([...workflow.matchAll(/^\s+branch: (.*)$/gm)].map((match) => match[1]), ["automation/update-timeline"]);
  assert.match(workflow, /^\s+delete-branch: true$/m);
  assert.match(workflow, /MERGED\)\n\s+gh api --silent -X DELETE "repos\/\$GITHUB_REPOSITORY\/git\/refs\/heads\/\$BRANCH"/);
});

test("the plugin's page links PLexus's documentation as of the release it pins", () => {
  const plexus = readJson("package.json").devDependencies["@evref-bl/plexus"];
  const page = fs.readFileSync(path.join(root, "plugin/README.md"), "utf8");
  const links = [...page.matchAll(/Evref-BL\/PLexus\/(?:blob|tree)\/([^/\s)]+)/g)].map((match) => match[1]);
  assert.ok(links.length > 0);
  for (const ref of links) assert.equal(ref, `v${plexus}`);
});

// npx reads the npm files of the project it runs in, which stop a command or
// change what it runs, unless it is given another folder to read them in.
test("every npx command the pages and skills give keeps the project's npm files out", () => {
  const skills = ownSkills.map((name) => `plugin/skills/${name}/SKILL.md`);
  for (const page of ["README.md", "plugin/README.md", ...skills]) {
    const text = fs.readFileSync(path.join(root, page), "utf8");
    for (const [command] of text.matchAll(/^ *npx .*$/gm)) {
      assert.match(command, /^ *npx (--yes )?"--prefix=~\/\/" --location=global --global=false @evref-bl\//, page);
    }
  }
});

test("the skill for when the server does not start runs the release the server does", () => {
  const plexus = readJson("package.json").devDependencies["@evref-bl/plexus"];
  const skill = fs.readFileSync(path.join(root, "plugin/skills/pharo-tools-missing/SKILL.md"), "utf8");
  const named = [...skill.matchAll(/@evref-bl\/plexus@(\S+)/g)].map((match) => match[1]);
  assert.ok(named.length > 0);
  for (const version of named) assert.equal(version, plexus);
});

// The plugin directory scans plugin/ alone, and a host installs nothing into
// it: it holds only what a host reads.
test("the plugin's folder holds only what a host reads", () => {
  const entries = fs.readdirSync(path.join(root, "plugin")).filter((name) => name !== ".DS_Store");
  assert.deepEqual(entries.sort(), [
    ".antigravity-plugin",
    ".claude-plugin",
    ".mcp.json",
    "README.md",
    "mcp.json",
    "mcp_config.json",
    "plugin.json",
    "skills",
  ]);
});

// CI and the release train install from the lock, which the train refreshes
// after set-version.mjs; a lock that disagrees would test other versions than
// the release names.
test("the lock records the release and its pins", () => {
  const packageJson = readJson("package.json");
  const lock = readJson("package-lock.json");
  assert.equal(lock.version, packageJson.version);
  assert.equal(lock.packages[""].version, packageJson.version);
  assert.deepEqual(lock.packages[""].dependencies, packageJson.dependencies);
  assert.deepEqual(lock.packages[""].devDependencies, packageJson.devDependencies);
});

// npm and GitHub find the licence by its text, not by package.json.
test("ships the full text of the licence it declares", () => {
  assert.equal(readJson("package.json").license, "Apache-2.0");
  const license = fs.readFileSync(path.join(root, "LICENSE"), "utf8");
  assert.match(license, /^\s*Apache License\s+Version 2\.0, January 2004/);
  assert.ok(license.includes("9. Accepting Warranty or Additional Liability."));
  assert.ok(license.includes("END OF TERMS AND CONDITIONS"));
});
