import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { copiedHosts, pinnedHosts } from "../scripts/copy-hosts.mjs";
import { hosts as mcpHosts } from "../src/hosts.js";
import { codexConfig, hosts, install, jsonConfig, Refusal, serverCommand, thisRelease } from "../src/install.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const command = serverCommand("9.9.9");

/** OpenCode's configuration with its pharo server running `command`, as an install writes it. */
const openCodeConfig = (text, command) => jsonConfig(text, mcpHosts.opencode.local(command), "opencode.json", mcpHosts.opencode.servers);

function temporaryProject(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "pharo-agent-install-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function read(directory, file) {
  return fs.readFileSync(path.join(directory, file), "utf8");
}

test("the hosts are the pinned pharo-mcp's, as npm run hosts copies them", () => {
  assert.equal(read(root, path.relative(root, copiedHosts)), fs.readFileSync(pinnedHosts, "utf8"), "run npm run hosts and commit what it writes");
});

test("the server entry runs the PLexus the release pins, in the project", () => {
  const release = thisRelease();
  assert.equal(release.plexus, JSON.parse(read(root, "package.json")).devDependencies["@evref-bl/plexus"]);
  assert.deepEqual(serverCommand(release.plexus), ["npx", "--yes", `@evref-bl/plexus@${release.plexus}`, "mcp", "--project", "."]);
});

test("Codex gets a pharo table, after what the file already holds, waiting as long as Claude Code", () => {
  const table =
    '[mcp_servers.pharo]\ncommand = "npx"\nargs = ["--yes", "@evref-bl/plexus@9.9.9", "mcp", "--project", "."]\nstartup_timeout_sec = 60\ntool_timeout_sec = 1800\n';
  assert.equal(codexConfig("", command), table);
  assert.equal(codexConfig('model = "o3"\n\n[mcp_servers.other]\ncommand = "x"\n', command), `model = "o3"\n\n[mcp_servers.other]\ncommand = "x"\n\n${table}`);
});

test("Codex's pharo table gets the release's command where it was, its other settings and waits kept", () => {
  const before = [
    'model = "o3"',
    "",
    '[mcp_servers."pharo"]',
    'command = "old"',
    "args = [",
    '  "mcp",',
    "]",
    "startup_timeout_sec = 120",
    "",
    "[profiles.fast]",
    'model = "o4"',
    "",
    "[mcp_servers.pharo.env]",
    'PLEXUS_HOME = "/elsewhere"',
    "",
  ].join("\n");
  const after = codexConfig(before, command);
  assert.equal(
    after,
    [
      'model = "o3"',
      "",
      '[mcp_servers."pharo"]',
      'command = "npx"',
      'args = ["--yes", "@evref-bl/plexus@9.9.9", "mcp", "--project", "."]',
      "tool_timeout_sec = 1800",
      "startup_timeout_sec = 120",
      "",
      "[profiles.fast]",
      'model = "o4"',
      "",
      "[mcp_servers.pharo.env]",
      'PLEXUS_HOME = "/elsewhere"',
      "",
    ].join("\n"),
  );
  assert.equal(codexConfig(after, command), after);
});

test("Codex's pharo table ends at an array of tables, which keeps its keys", () => {
  const before = ['[mcp_servers.pharo]', 'command = "old"', "", "[[hooks.session_start]]", 'command = "echo hi"', ""].join("\n");
  assert.equal(
    codexConfig(before, command),
    [
      "[mcp_servers.pharo]",
      'command = "npx"',
      'args = ["--yes", "@evref-bl/plexus@9.9.9", "mcp", "--project", "."]',
      "startup_timeout_sec = 60",
      "tool_timeout_sec = 1800",
      "",
      "[[hooks.session_start]]",
      'command = "echo hi"',
      "",
    ].join("\n"),
  );
});

test("Codex's multi-line strings are values, never a table or a key", () => {
  const notes = ['notes = """', "[mcp_servers.pharo]", 'command = "quoted"', '"""', "rules = '''", 'args = ["x"]', "'''"];
  const before = [
    ...notes,
    "",
    "[mcp_servers.pharo]",
    'command = """',
    "old",
    '"""',
    'args = [ # the old ones',
    '  "mcp", "]",',
    "]",
    'description = "a \\"quoted\\" [name]"',
    "",
  ].join("\n");
  assert.equal(
    codexConfig(before, command),
    [
      ...notes,
      "",
      "[mcp_servers.pharo]",
      'command = "npx"',
      'args = ["--yes", "@evref-bl/plexus@9.9.9", "mcp", "--project", "."]',
      "startup_timeout_sec = 60",
      "tool_timeout_sec = 1800",
      'description = "a \\"quoted\\" [name]"',
      "",
    ].join("\n"),
  );
  // A table named only in a string is added.
  assert.match(codexConfig(notes.join("\n"), command), /'''\n\n\[mcp_servers\.pharo\]\ncommand = "npx"\n/);
});

test("Codex's pharo server in another form is left to the user", () => {
  for (const text of [
    'mcp_servers.pharo.command = "x"\n',
    'mcp_servers = { pharo = { command = "x" } }\n',
    'mcp_servers = {\n  pharo = { command = "x" },\n}\n',
    '[mcp_servers]\npharo = { command = "x" }\n',
  ]) {
    assert.throws(() => codexConfig(text, command), Refusal, text);
  }
});

test("a file written with a byte-order mark or CRLF line ends keeps them", () => {
  const json = '﻿{\r\n  "mcpServers": {\r\n    "other": { "command": "other" }\r\n  }\r\n}\r\n';
  const edited = jsonConfig(json, mcpHosts.agents.local(command), ".mcp.json", mcpHosts.agents.servers);
  assert.ok(edited.startsWith('﻿{\r\n  "mcpServers": {\r\n'), edited);
  assert.doesNotMatch(edited, /[^\r]\n/);
  assert.deepEqual(Object.keys(JSON.parse(edited.slice(1)).mcpServers), ["other", "pharo"]);

  const toml = '﻿model = "o3"\r\n\r\n[mcp_servers.pharo]\r\ncommand = "old"\r\n';
  assert.equal(
    codexConfig(toml, command),
    `﻿model = "o3"\r\n\r\n[mcp_servers.pharo]\r\ncommand = "npx"\r\nargs = ["--yes", "@evref-bl/plexus@9.9.9", "mcp", "--project", "."]\r\nstartup_timeout_sec = 60\r\ntool_timeout_sec = 1800\r\n`,
  );
});

test("a write that fails partway leaves the file as it was", (t) => {
  const project = temporaryProject(t);
  const config = path.join(project, ".mcp.json");
  const before = '{"mcpServers": {"other": {"command": "other"}}}\n';
  fs.writeFileSync(config, before);
  // A disk that fills up halfway through the server file.
  const write = fs.writeFileSync;
  t.mock.method(fs, "writeFileSync", (file, content, options) => {
    if (path.basename(String(file)).startsWith(".mcp.json")) {
      write(file, String(content).slice(0, 10), options);
      throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });
    }
    return write(file, content, options);
  });
  assert.throws(() => install({ project }), /ENOSPC/);
  assert.equal(read(project, ".mcp.json"), before);
  assert.deepEqual(fs.readdirSync(project).sort(), [".agents", ".mcp.json"]);
});

/** Makes a symbolic link, or skips the test where the system lets no user make one. */
function symlinkOrSkip(t, target, link) {
  try {
    fs.symlinkSync(target, link);
    return true;
  } catch (error) {
    if (error.code !== "EPERM") throw error;
    t.skip("this system lets no user make a symbolic link");
    return false;
  }
}

test("a server file that is a link is written through it, made where it names none yet", (t) => {
  const project = temporaryProject(t);
  const shared = path.join(project, "shared");
  fs.mkdirSync(shared);
  fs.writeFileSync(path.join(shared, "mcp.json"), '{"mcpServers": {}}\n');
  if (!symlinkOrSkip(t, path.join("shared", "mcp.json"), path.join(project, ".mcp.json"))) return;
  install({ project });
  assert.ok(fs.lstatSync(path.join(project, ".mcp.json")).isSymbolicLink());
  assert.ok(JSON.parse(read(shared, "mcp.json")).mcpServers.pharo);

  // A link to a file not made yet makes it, and stays a link.
  const dangling = temporaryProject(t);
  fs.mkdirSync(path.join(dangling, "shared"));
  symlinkOrSkip(t, path.join("shared", "mcp.json"), path.join(dangling, ".mcp.json"));
  install({ project: dangling });
  assert.ok(fs.lstatSync(path.join(dangling, ".mcp.json")).isSymbolicLink());
  assert.ok(JSON.parse(read(dangling, "shared/mcp.json")).mcpServers.pharo);
});

test("a server file keeps its permissions, and its other names their content", (t) => {
  const project = temporaryProject(t);
  const config = path.join(project, ".mcp.json");
  fs.writeFileSync(config, "{}\n");
  fs.linkSync(config, path.join(project, "also.json"));
  if (process.platform !== "win32") fs.chmodSync(config, 0o664);
  install({ project });
  assert.ok(JSON.parse(read(project, "also.json")).mcpServers.pharo);
  if (process.platform !== "win32") assert.equal(fs.statSync(config).mode & 0o777, 0o664);
});

test("a server file that cannot be written is refused, and nothing is written", (t) => {
  if (process.getuid?.() === 0) return t.skip("root writes any file");
  const project = temporaryProject(t);
  const config = path.join(project, ".mcp.json");
  fs.writeFileSync(config, "{}\n");
  fs.chmodSync(config, 0o444);
  try {
    assert.throws(() => install({ project }), (error) => error instanceof Refusal && /^\.mcp\.json cannot be written/.test(error.message));
    assert.deepEqual(fs.readdirSync(project), [".mcp.json"]);
    assert.equal(read(project, ".mcp.json"), "{}\n");
  } finally {
    // Windows deletes no read-only file.
    fs.chmodSync(config, 0o644);
  }
});

test("OpenCode gets the pharo server under mcp.servers, every other key kept", () => {
  assert.deepEqual(JSON.parse(openCodeConfig("", command)), {
    $schema: "https://opencode.ai/config.json",
    mcp: { servers: { pharo: { type: "local", command } } },
  });
  const edited = openCodeConfig('{\n    "model": "x",\n    "mcp": { "servers": { "other": { "type": "remote" } } }\n}\n', command);
  assert.deepEqual(JSON.parse(edited), {
    model: "x",
    mcp: { servers: { other: { type: "remote" }, pharo: { type: "local", command } } },
  });
  assert.match(edited, /^\{\n {4}"model"/);
});

test("OpenCode's older shape is kept where the file lists other servers that way", () => {
  assert.deepEqual(JSON.parse(openCodeConfig('{"mcp": {"other": {"type": "remote"}}}', command)).mcp, {
    other: { type: "remote" },
    pharo: { type: "local", command, enabled: true },
  });
  // An entry the README gave in that shape, alone, moves to the current one.
  assert.deepEqual(JSON.parse(openCodeConfig('{"mcp": {"pharo": {"type": "local", "command": ["old"]}}}', command)).mcp, {
    servers: { pharo: { type: "local", command } },
  });
});

test("OpenCode's pharo entry keeps what it set besides the command", () => {
  const earlier = '{"mcp": {"servers": {"pharo": {"type": "local", "command": ["old"], "timeout": 60, "codemode": true}}}}';
  const after = openCodeConfig(earlier, command);
  assert.deepEqual(JSON.parse(after).mcp.servers.pharo, { type: "local", command, timeout: 60, codemode: true });
  assert.equal(openCodeConfig(after, command), after);
});

test("an OpenCode configuration that is not plain JSON is left to the user, with the entry to add", () => {
  for (const text of ['{\n  // comment\n  "mcp": {}\n}', "[]", '{"mcp": []}', '{"mcp": {"servers": 1}}']) {
    assert.throws(() => openCodeConfig(text, command), (error) => error instanceof Refusal && error.message.includes('"pharo": {"type":"local"'), text);
  }
  assert.throws(() => codexConfig('mcp_servers.pharo.command = "x"\n', command), /\[mcp_servers\.pharo\]\ncommand = "npx"/);
});

test("install writes the skills and the server entry, and again the same", (t) => {
  const project = temporaryProject(t);
  fs.mkdirSync(path.join(project, ".agents/skills/mine"), { recursive: true });
  fs.writeFileSync(path.join(project, ".agents/skills/mine/SKILL.md"), "mine");

  const release = thisRelease();
  const first = install({ host: "codex", project });
  const skills = fs
    .readdirSync(release.skills, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  assert.deepEqual(first.skills, skills);
  for (const name of skills) {
    assert.equal(read(project, `.agents/skills/${name}/SKILL.md`), read(release.skills, `${name}/SKILL.md`));
  }
  assert.deepEqual(JSON.parse(read(project, ".agents/skills/.pharo-agent.json")), { release: release.version, skills });
  assert.match(read(project, ".codex/config.toml"), new RegExp(`@evref-bl/plexus@${release.plexus.replaceAll(".", "\\.")}`));

  const again = install({ host: "codex", project });
  assert.deepEqual(again.removed, []);
  assert.equal(read(project, ".agents/skills/mine/SKILL.md"), "mine");
});

test("a later release removes the skills it no longer carries, and only those", (t) => {
  const project = temporaryProject(t);
  const release = (version, names) => {
    const skills = path.join(project, `release-${version}`);
    for (const name of names) {
      fs.mkdirSync(path.join(skills, name), { recursive: true });
      fs.writeFileSync(path.join(skills, name, "SKILL.md"), `${name} ${version}`);
    }
    return { version, plexus: "9.9.9", skills };
  };
  install({ host: "opencode", project, release: release("1.0.0", ["pharo-a", "pharo-b"]) });
  fs.mkdirSync(path.join(project, ".agents/skills/mine"));
  const later = install({ host: "opencode", project, release: release("1.1.0", ["pharo-b", "pharo-c"]) });

  assert.deepEqual(later.removed, ["pharo-a"]);
  assert.deepEqual(fs.readdirSync(path.join(project, ".agents/skills")).sort(), [".pharo-agent.json", "mine", "pharo-b", "pharo-c"]);
  assert.equal(read(project, ".agents/skills/pharo-b/SKILL.md"), "pharo-b 1.1.0");
});

test("a refusal writes nothing", (t) => {
  const project = temporaryProject(t);
  fs.writeFileSync(path.join(project, "opencode.json"), "{ not json");
  assert.throws(() => install({ host: "opencode", project }), Refusal);
  assert.deepEqual(fs.readdirSync(project), ["opencode.json"]);
  assert.equal(read(project, "opencode.json"), "{ not json");
});

/**
 * The command, run in `project` offline: the fetch of PLexus fails at once,
 * and the install still succeeds. A PLexus that ran would keep its settings
 * and images apart from the user's.
 */
function commandIn(t, project) {
  const scratch = temporaryProject(t);
  const env = {
    ...process.env,
    npm_config_offline: "true",
    npm_config_cache: path.join(scratch, "npm-cache"),
    XDG_CONFIG_HOME: path.join(scratch, "config"),
    PLEXUS_HOME: path.join(scratch, "plexus"),
  };
  return (...args) => spawnSync(process.execPath, [path.join(root, "src/cli.js"), ...args], { cwd: project, encoding: "utf8", env });
}

test("the command installs, refuses, and reads its command line", (t) => {
  const project = temporaryProject(t);
  const run = commandIn(t, project);

  const installed = run("install", "--host", "OpenCode");
  assert.equal(installed.status, 0, installed.stderr);
  assert.equal(installed.stderr, "");
  assert.match(installed.stdout, /^Installed pharo-agent .* for OpenCode in /);
  assert.match(installed.stdout, /PLexus .* could not be fetched now/);
  assert.ok(fs.existsSync(path.join(project, "opencode.json")));

  const codex = run("install", "--host=codex");
  assert.equal(codex.status, 0, codex.stderr);
  assert.equal(codex.stderr, "");
  assert.equal(run("--version").stdout.trim(), thisRelease().version);

  const claude = run("install", "--host", "claude");
  assert.equal(claude.status, 1);
  assert.match(claude.stderr, /marketplace/);

  for (const args of [[], ["setup"], ["install", "--host"], ["install", "--host", "vscode"], ["install", "--dir", "."]]) {
    const unreadable = run(...args);
    assert.equal(unreadable.status, 2, args.join(" "));
    assert.match(unreadable.stderr, /Usage: pharo-agent install \[--host </);
  }
});

const url = "http://127.0.0.1:4000";
const inProject = serverCommand(thisRelease().plexus);
const givenProject = serverCommand(thisRelease().plexus, { project: false });
const commandAndArgs = (run) => ({ command: run[0], args: run.slice(1) });
const stdio = (run) => ({ type: "stdio", ...commandAndArgs(run) });

// Each host without the plugin as its documentation, or its source, says,
// 2026-12-03: where it reads a project's skills, its project MCP file, the
// stdio entry, and whether it starts the server in the project.
const jsonHosts = {
  copilot: { skills: ".github/skills", file: ".mcp.json", key: "mcpServers", entry: stdio(givenProject) },
  cursor: { skills: ".agents/skills", file: ".cursor/mcp.json", key: "mcpServers", entry: stdio(givenProject) },
  devin: { skills: ".agents/skills", file: ".devin/mcp_config.json", key: "mcpServers", entry: commandAndArgs(givenProject) },
  factory: { skills: ".agents/skills", file: ".factory/mcp.json", key: "mcpServers", entry: stdio(givenProject) },
  gemini: { skills: ".agents/skills", file: ".gemini/settings.json", key: "mcpServers", entry: commandAndArgs(givenProject) },
  junie: { skills: ".agents/skills", file: ".junie/mcp/mcp.json", key: "mcpServers", entry: commandAndArgs(inProject) },
  kiro: { skills: ".kiro/skills", file: ".kiro/settings/mcp.json", key: "mcpServers", entry: commandAndArgs(givenProject) },
  qwen: { skills: ".agents/skills", file: ".qwen/settings.json", key: "mcpServers", entry: commandAndArgs(givenProject) },
  amp: { skills: ".agents/skills", file: ".amp/settings.json", key: "amp.mcpServers", entry: commandAndArgs(givenProject) },
  zed: { skills: ".agents/skills", file: ".zed/settings.json", key: "context_servers", entry: commandAndArgs(inProject) },
  [undefined]: { skills: ".agents/skills", file: ".mcp.json", key: "mcpServers", entry: stdio(givenProject) },
};

test("every host the installer names is checked against its documentation", () => {
  assert.deepEqual(Object.keys(hosts).sort(), ["codex", "opencode", ...Object.keys(jsonHosts).filter((name) => name !== "undefined")].sort());
});

for (const [name, { skills, file, key, entry }] of Object.entries(jsonHosts)) {
  const host = name === "undefined" ? undefined : name;
  test(`install for ${host ?? "any host"} writes the skills in ${skills} and the server in ${file}, and again the same`, (t) => {
    const project = temporaryProject(t);
    const done = install({ host, project });
    assert.equal(done.config, file);
    assert.ok(fs.existsSync(path.join(project, skills, "pharo-image-sync", "SKILL.md")));
    assert.ok(fs.existsSync(path.join(project, skills, ".pharo-agent.json")));
    const written = read(project, file);
    assert.deepEqual(JSON.parse(written)[key].pharo, entry);

    install({ host, project });
    assert.equal(read(project, file), written);
  });
}

test("a host's JSON file keeps its other servers and keys, and the pharo entry what it set besides its transport", () => {
  const before = JSON.stringify(
    { theme: "dark", mcpServers: { other: { command: "other" }, pharo: { type: "http", url, env: { PLEXUS_HOME: "/elsewhere" }, timeout: 600 } } },
    null,
    4,
  );
  const after = jsonConfig(before, mcpHosts.gemini.local(command), ".mcp.json", mcpHosts.agents.servers);
  assert.deepEqual(JSON.parse(after), {
    theme: "dark",
    mcpServers: {
      other: { command: "other" },
      pharo: { command: "npx", args: command.slice(1), env: { PLEXUS_HOME: "/elsewhere" }, timeout: 600 },
    },
  });
  assert.match(after, /^ {4}"theme"/m);
});

test("a host's file that is not plain JSON is left to the user, with the entry to add", (t) => {
  const project = temporaryProject(t);
  fs.mkdirSync(path.join(project, ".zed"));
  fs.writeFileSync(path.join(project, ".zed/settings.json"), "// Zed\n{}\n");
  assert.throws(
    () => install({ host: "zed", project }),
    (error) => error instanceof Refusal && /not plain JSON[\s\S]*"context_servers"[\s\S]*"pharo": \{"command":"npx"/.test(error.message),
  );
  assert.deepEqual(fs.readdirSync(project), [".zed"]);
});

test("the command installs for any host with no --host, and says what a host still needs", (t) => {
  const project = temporaryProject(t);
  const run = commandIn(t, project);

  const any = run("install");
  assert.equal(any.status, 0, any.stderr);
  assert.equal(any.stderr, "");
  assert.match(any.stdout, /^Installed pharo-agent .* for any host in /);
  assert.match(any.stdout, /as a local command: npx --yes @evref-bl\/plexus@\S+ mcp$/m);
  assert.ok(fs.existsSync(path.join(project, ".agents/skills/.pharo-agent.json")));

  const amp = run("install", "--host", "Amp");
  assert.equal(amp.status, 0, amp.stderr);
  assert.equal(amp.stderr, "");
  assert.match(amp.stdout, /amp mcp approve pharo/);
});
