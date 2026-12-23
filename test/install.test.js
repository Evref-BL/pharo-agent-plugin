import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { copies } from "../scripts/copy-hosts.mjs";
import { hosts, install, Refusal, serverCommand, thisRelease } from "../src/install.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** This release, running a PLexus of its own. */
const release = { ...thisRelease(), plexus: "9.9.9" };
const command = serverCommand(release.plexus);
/** Where a pharo server over HTTP listened, as entries written by hand name it. */
const url = "http://127.0.0.1:4000";

/** The table an install writes for Codex. */
const codexTable = `[mcp_servers.pharo]
command = "npx"
args = ["--yes", "--prefix", "~//", "--location=global", "--global=false", "@evref-bl/plexus@9.9.9", "mcp", "--project", "."]
startup_timeout_sec = 60
tool_timeout_sec = 1800
`;

function temporaryProject(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "pharo-agent-install-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function read(directory, file) {
  return fs.readFileSync(path.join(directory, file), "utf8");
}

function write(directory, file, text) {
  fs.mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
  fs.writeFileSync(path.join(directory, file), text);
}

test("the hosts and the server entry's editor are the pinned pharo-mcp's, as npm run hosts copies them", () => {
  assert.deepEqual(copies.map(({ copied }) => path.relative(root, copied)).sort(), [path.join("src", "host-config.js"), path.join("src", "hosts.js")]);
  for (const { pinned, copied } of copies) {
    assert.equal(read(root, path.relative(root, copied)), fs.readFileSync(pinned, "utf8"), "run npm run hosts and commit what it writes");
  }
});

test("the server entry runs the PLexus the release pins, in the project", () => {
  const release = thisRelease();
  assert.equal(release.plexus, JSON.parse(read(root, "package.json")).devDependencies["@evref-bl/plexus"]);
  assert.deepEqual(serverCommand(release.plexus), ["npx", "--yes", "--prefix", "~//", "--location=global", "--global=false", `@evref-bl/plexus@${release.plexus}`, "mcp", "--project", "."]);
});

test("Codex gets a pharo table, after what the file already holds, waiting as long as Claude Code", (t) => {
  const fresh = temporaryProject(t);
  install({ host: "codex", project: fresh, release });
  assert.equal(read(fresh, ".codex/config.toml"), codexTable);

  const project = temporaryProject(t);
  write(project, ".codex/config.toml", 'model = "o3"\n\n[mcp_servers.other]\ncommand = "x"\n');
  install({ host: "codex", project, release });
  assert.equal(read(project, ".codex/config.toml"), `model = "o3"\n\n[mcp_servers.other]\ncommand = "x"\n\n${codexTable}`);
});

test("Codex's pharo server over HTTP becomes the release's command, every other line kept", (t) => {
  const project = temporaryProject(t);
  const notes = ["# The project's Codex", 'developer_instructions = """', "[mcp_servers.pharo]", 'url = "quoted"', '"""'];
  const rest = ["", "[mcp_servers.other]", 'command = "x"', ""];
  write(
    project,
    ".codex/config.toml",
    [...notes, "", "[mcp_servers.pharo]", `url = "${url}"`, "tool_timeout_sec = 99 # tests run long", 'bearer_token_env_var = "T"', ...rest].join("\n"),
  );
  install({ host: "codex", project, release });
  // The keys only HTTP takes go, as Codex refuses them beside a command; the
  // wait the table set stays, and the one it did not is added.
  const after = [
    ...notes,
    "",
    "[mcp_servers.pharo]",
    'command = "npx"',
    'args = ["--yes", "--prefix", "~//", "--location=global", "--global=false", "@evref-bl/plexus@9.9.9", "mcp", "--project", "."]',
    "startup_timeout_sec = 60",
    "tool_timeout_sec = 99 # tests run long",
    ...rest,
  ].join("\n");
  assert.equal(read(project, ".codex/config.toml"), after);

  install({ host: "codex", project, release });
  assert.equal(read(project, ".codex/config.toml"), after);
});

test("Codex's pharo server of an earlier release runs this one's PLexus, its env and waits kept", (t) => {
  const project = temporaryProject(t);
  const env = ["", "[mcp_servers.pharo.env]", 'PLEXUS_HOME = "/elsewhere"', ""];
  write(
    project,
    ".codex/config.toml",
    ['[mcp_servers."pharo"]', 'command = "npx"', "args = [", '  "--yes", "@evref-bl/plexus@1.0.0", "mcp",', "]", "startup_timeout_sec = 120", ...env].join("\n"),
  );
  install({ host: "codex", project, release });
  assert.equal(
    read(project, ".codex/config.toml"),
    [
      '[mcp_servers."pharo"]',
      'command = "npx"',
      'args = ["--yes", "--prefix", "~//", "--location=global", "--global=false", "@evref-bl/plexus@9.9.9", "mcp", "--project", "."]',
      "tool_timeout_sec = 1800",
      "startup_timeout_sec = 120",
      ...env,
    ].join("\n"),
  );
});

test("a file written with a byte-order mark or CRLF line ends keeps them", (t) => {
  const project = temporaryProject(t);
  write(project, ".mcp.json", '﻿{\r\n  "mcpServers": {\r\n    "other": { "command": "other" }\r\n  }\r\n}\r\n');
  install({ project, release });
  const edited = read(project, ".mcp.json");
  assert.ok(edited.startsWith('﻿{\r\n  "mcpServers": {\r\n'), edited);
  assert.doesNotMatch(edited, /[^\r]\n/);
  assert.deepEqual(Object.keys(JSON.parse(edited.slice(1)).mcpServers), ["other", "pharo"]);

  write(project, ".codex/config.toml", '﻿model = "o3"\r\n\r\n[mcp_servers.pharo]\r\ncommand = "old"\r\n');
  install({ host: "codex", project, release });
  assert.equal(read(project, ".codex/config.toml"), `﻿model = "o3"\r\n\r\n${codexTable.replaceAll("\n", "\r\n")}`);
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

  // And the folder it names, when that is missing too.
  const nowhere = temporaryProject(t);
  symlinkOrSkip(t, path.join("missing", "mcp.json"), path.join(nowhere, ".mcp.json"));
  install({ project: nowhere });
  assert.ok(JSON.parse(read(nowhere, "missing/mcp.json")).mcpServers.pharo);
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

test("OpenCode gets the pharo server under mcp.servers, and one of the older shape moves there", (t) => {
  const project = temporaryProject(t);
  install({ host: "opencode", project, release });
  assert.deepEqual(JSON.parse(read(project, "opencode.json")), {
    $schema: "https://opencode.ai/config.json",
    mcp: { servers: { pharo: { type: "local", command } } },
  });
  // An entry the README gave in that shape, alone, keeping what it set.
  write(project, "opencode.json", '{\n    "model": "x",\n    "mcp": {"pharo": {"type": "local", "command": ["old"], "enabled": true, "timeout": 60}}\n}\n');
  install({ host: "opencode", project, release });
  const edited = read(project, "opencode.json");
  assert.deepEqual(JSON.parse(edited), { model: "x", mcp: { servers: { pharo: { type: "local", command, timeout: 60 } } } });
  assert.match(edited, /^\{\n {4}"model"/);
});

test("OpenCode's entry goes in the file that lists it, and a commented one that lists it is refused rather than listed twice", (t) => {
  // OpenCode merges opencode.json and opencode.jsonc: a second pharo would take keys of both.
  const listed = temporaryProject(t);
  const commented = '{\n  // mine\n  "mcp": { "pharo": { "type": "remote", "url": "http://old", "headers": { "A": "b" } } }\n}\n';
  write(listed, "opencode.json", commented);
  assert.throws(
    () => install({ host: "opencode", project: listed, release }),
    (error) => error instanceof Refusal && /^opencode\.json is left as it is: it is not plain JSON\. Put this entry in place of its pharo server by hand:\n\n/.test(error.message),
  );
  assert.deepEqual(fs.readdirSync(listed), ["opencode.json"]);
  assert.equal(read(listed, "opencode.json"), commented);

  // A commented file that does not list it gets a plain opencode.jsonc beside it.
  const unlisted = temporaryProject(t);
  write(unlisted, "opencode.json", '{\n  // mine\n  "model": "x",\n}\n');
  install({ host: "opencode", project: unlisted, release });
  assert.deepEqual(JSON.parse(read(unlisted, "opencode.jsonc")).mcp, { servers: { pharo: { type: "local", command } } });

  // The file that lists it is the one changed, whichever comes first.
  const second = temporaryProject(t);
  write(second, "opencode.json", "{}\n");
  write(second, "opencode.jsonc", JSON.stringify({ mcp: { servers: { pharo: { type: "local", command: ["old"] } } } }));
  install({ host: "opencode", project: second, release });
  assert.equal(read(second, "opencode.json"), "{}\n");
  assert.deepEqual(JSON.parse(read(second, "opencode.jsonc")).mcp.servers.pharo, { type: "local", command });

  // A file OpenCode cannot read at all is refused, not passed over.
  const broken = temporaryProject(t);
  write(broken, "opencode.json", "{ not json");
  assert.throws(() => install({ host: "opencode", project: broken, release }), (error) => error instanceof Refusal && /^opencode\.json is left as it is: it is not plain JSON\. Add this entry by hand:/.test(error.message));
  assert.deepEqual(fs.readdirSync(broken), ["opencode.json"]);
});

test("Codex's pharo server written inline is refused, with the table to put in its place", (t) => {
  const project = temporaryProject(t);
  const inline = '[mcp_servers]\npharo = { url = "http://old" }\n';
  write(project, ".codex/config.toml", inline);
  assert.throws(
    () => install({ host: "codex", project, release }),
    (error) => error instanceof Refusal && /: it writes the pharo server in a form this does not replace, which this table does\. Put this entry in place of its pharo server by hand:\n\n\[mcp_servers\.pharo\]/.test(error.message),
  );
  assert.equal(read(project, ".codex/config.toml"), inline);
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
  antigravity: {
    skills: ".agents/skills",
    file: ".agents/mcp_config.json",
    key: "mcpServers",
    entry: { ...commandAndArgs(givenProject), timeoutSeconds: 1800 },
  },
  junie: { skills: ".agents/skills", file: ".junie/mcp/mcp.json", key: "mcpServers", entry: commandAndArgs(inProject) },
  kiro: { skills: ".kiro/skills", file: ".kiro/settings/mcp.json", key: "mcpServers", entry: commandAndArgs(givenProject) },
  qwen: { skills: ".agents/skills", file: ".qwen/settings.json", key: "mcpServers", entry: commandAndArgs(givenProject) },
  amp: { skills: ".agents/skills", file: ".amp/settings.json", key: "amp.mcpServers", entry: commandAndArgs(givenProject) },
  zed: { skills: ".agents/skills", file: ".zed/settings.json", key: "context_servers", entry: commandAndArgs(inProject) },
  juggler: {
    skills: ".agents/skills",
    file: ".juggler/mcp.json",
    key: "mcpServers",
    entry: { transport: "stdio", ...commandAndArgs(givenProject) },
  },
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

test("a host's JSON file keeps its other servers and keys, and the pharo entry what it set besides its transport", (t) => {
  const project = temporaryProject(t);
  const pharo = { httpUrl: url, headers: { Authorization: "Bearer x" }, timeout: 600, trust: true };
  write(project, ".gemini/settings.json", JSON.stringify({ theme: "dark", mcpServers: { other: { command: "other" }, pharo } }, null, 4));
  install({ host: "gemini", project, release });
  const after = read(project, ".gemini/settings.json");
  // The keys only HTTP takes go with the URL.
  assert.deepEqual(JSON.parse(after), {
    theme: "dark",
    mcpServers: {
      other: { command: "other" },
      pharo: { command: "npx", args: serverCommand(release.plexus, { project: false }).slice(1), timeout: 600, trust: true },
    },
  });
  assert.match(after, /^ {4}"theme"/m);
});

test("a server file that holds the entry already is left as it is, read-only or not", (t) => {
  const project = temporaryProject(t);
  const entry = { env: { PLEXUS_HOME: "/elsewhere" }, type: "stdio", command: "npx", args: serverCommand(release.plexus, { project: false }).slice(1) };
  const before = `{"mcpServers": {"pharo": ${JSON.stringify(entry)}}}`;
  write(project, ".cursor/mcp.json", before);
  install({ host: "cursor", project, release });
  assert.equal(read(project, ".cursor/mcp.json"), before);
  const config = path.join(project, ".cursor/mcp.json");
  fs.chmodSync(config, 0o444);
  try {
    install({ host: "cursor", project, release });
    assert.equal(read(project, ".cursor/mcp.json"), before);
  } finally {
    fs.chmodSync(config, 0o644);
  }
});

test("a server file the host reads that cannot be read is refused, and nothing is written", (t) => {
  const project = temporaryProject(t);
  write(project, "opencode.json", "{}\n");
  fs.mkdirSync(path.join(project, "opencode.jsonc"));
  assert.throws(
    () => install({ host: "opencode", project, release }),
    (error) => error instanceof Refusal && /^opencode\.jsonc cannot be read \(EISDIR\): make it a file you can read/.test(error.message),
  );
  assert.deepEqual(fs.readdirSync(project).sort(), ["opencode.json", "opencode.jsonc"]);
  assert.equal(read(project, "opencode.json"), "{}\n");
});

test("a server file this cannot read is refused, with the entry to add, and nothing at all is written", (t) => {
  const cases = [
    ["zed", ".zed/settings.json", "// Zed\n{}\n", /: it is not plain JSON\. [^\n]*:\n\n\{\n {2}"context_servers": \{\n {4}"pharo": \{\n {6}"command": "npx"/],
    ["codex", ".codex/config.toml", '[mcp_servers.pharo\ncommand = "x"\n', /: it is not TOML this reads[^\n]*:\n\n\[mcp_servers\.pharo\]\ncommand = "npx"\n[^]*tool_timeout_sec = 1800$/],
  ];
  for (const [host, file, text, entry] of cases) {
    const project = temporaryProject(t);
    write(project, file, text);
    assert.throws(
      () => install({ host, project, release }),
      (error) => error instanceof Refusal && error.message.startsWith(`${file} is left as it is: `) && entry.test(error.message),
      host,
    );
    assert.deepEqual(fs.readdirSync(project), [path.dirname(file)]);
    assert.deepEqual(fs.readdirSync(path.join(project, path.dirname(file))), [path.basename(file)]);
    assert.equal(read(project, file), text);
  }
  // The command says it as it says any refusal.
  const project = temporaryProject(t);
  write(project, ".zed/settings.json", "// Zed\n{}\n");
  const refused = commandIn(t, project)("install", "--host", "zed");
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /^pharo-agent: \.zed\/settings\.json is left as it is: it is not plain JSON\. /);
});

test("the command installs for any host with no --host, and says what a host still needs", (t) => {
  const project = temporaryProject(t);
  const run = commandIn(t, project);

  const any = run("install");
  assert.equal(any.status, 0, any.stderr);
  assert.equal(any.stderr, "");
  assert.match(any.stdout, /^Installed pharo-agent .* for any host in /);
  assert.match(any.stdout, /as a local command: npx --yes --prefix "~\/\/" --location=global --global=false @evref-bl\/plexus@\S+ mcp$/m);
  assert.ok(fs.existsSync(path.join(project, ".agents/skills/.pharo-agent.json")));

  const amp = run("install", "--host", "Amp");
  assert.equal(amp.status, 0, amp.stderr);
  assert.equal(amp.stderr, "");
  assert.match(amp.stdout, /amp mcp approve pharo/);
});
