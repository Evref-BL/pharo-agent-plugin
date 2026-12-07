// @ts-check
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import zlib from "node:zlib";
import { evidence, installedPlugin, plexusPin, reportArguments, reportsFolder, runPlexus, runReport, whatFailed } from "../src/report.js";

/** @import { ImageInfo, ImageLogs } from "@evref-bl/plexus" */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const release = { version: "2.0.0", plexus: "1.9.0" };
// The session: from 14:00 to 14:30 UTC on 3 November 2026.
const session = { start: Date.parse("2026-11-03T14:00:00Z") / 1000, end: Date.parse("2026-11-03T14:30:00Z") / 1000 };

function temporary(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "pharo-agent-report-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

/** Claude Code's record of the plugin installed for the user, with the PLexus its server runs. */
function claudeWithPlugin(directory) {
  const claude = path.join(directory, "claude");
  const install = path.join(claude, "plugins", "cache", "evref-bl", "pharo-agent", "1.8.0");
  fs.mkdirSync(install, { recursive: true });
  fs.writeFileSync(
    path.join(install, ".mcp.json"),
    JSON.stringify({ mcpServers: { pharo: { command: "npx", args: ["--yes", "@evref-bl/plexus@1.8.0", "mcp"] } } }),
  );
  fs.writeFileSync(
    path.join(claude, "plugins", "installed_plugins.json"),
    JSON.stringify({
      version: 2,
      plugins: {
        "pharo-agent@evref-bl": [
          { scope: "user", installPath: install, version: "1.8.0", lastUpdated: "2026-11-01T08:00:00.000Z" },
        ],
      },
    }),
  );
  return claude;
}

/**
 * A PLexus that answers from `answers`, by command, and records what it was
 * asked. An answer that is a function is given the release and the project.
 * @param {Record<string, any>} answers
 * @param {Array<[string, string[]]>} asked
 * @returns {typeof runPlexus}
 */
function plexusAnswering(answers, asked = []) {
  return (version, project, args) => {
    asked.push([version, args]);
    const answer = typeof answers[args[1]] === "function" ? answers[args[1]]({ version, project }) : answers[args[1]];
    if (answer instanceof Error) {
      throw answer;
    }
    return answer;
  };
}

/**
 * An image as PLexus lists it, with the fields the report does not read.
 * @param {Omit<ImageInfo, "path" | "pids">} fields
 * @returns {ImageInfo}
 */
const image = (fields) => ({ path: `/images/${fields.name}/${fields.name}.image`, pids: [], ...fields });

const images = [
  image({
    name: "dev",
    state: "running",
    running: true,
    pharoVersion: "14.0",
    template: "Pharo 14.0 - 64bit (stable)",
    mcp: { source: "pin", version: "4.10.1" },
    lastUsed: "2026-11-03T09:00:00.000Z",
  }),
  image({ name: "probe", state: "stopped", running: false, mcp: { source: "script", script: "load.st" }, lastUsed: "2026-11-03T14:10:00.000Z" }),
  image({ name: "old", state: "stopped", running: false, lastUsed: "2026-10-01T09:00:00.000Z" }),
  image({ name: "crashed", state: "stopped", running: false, lastUsed: "2026-10-02T09:00:00.000Z" }),
  // Started, and used, only after the session.
  image({ name: "next", state: "running", running: true, lastUsed: "2026-11-04T09:00:00.000Z" }),
  image({ name: "later", state: "stopped", running: false, lastUsed: "2026-11-03T15:00:00.000Z" }),
  // Started before the session, called in it, stopped without saving.
  image({ name: "called", state: "stopped", running: false, lastUsed: "2026-10-05T09:00:00.000Z" }),
];
/** @type {ImageLogs[]} */
const logs = [
  { name: "dev", debugLog: [], starts: [] },
  { name: "probe", debugLog: [], starts: [] },
  // Started the day before, still printing while the session ran.
  { name: "old", debugLog: [], starts: [{ started: "2026-11-02T08:00:00.000Z", stdout: "still printing" }] },
  {
    name: "crashed",
    debugLog: [{ time: "2026-11-03T14:20:00.000Z", text: "Error: boom\n3 November 2026 3:20:00 pm" }],
    earlierEntries: 2,
    debugLogFrom: "2026-11-03T14:10:00.000Z",
    // A start that printed nothing, then one that crashed.
    starts: [{ started: "2026-11-03T14:05:00.000Z" }, { started: "2026-11-03T14:15:00.000Z", stderr: "segmentation fault" }],
  },
];

test("the evidence says the versions, the images used while the session ran, and what they logged", (t) => {
  const directory = temporary(t);
  const asked = [];
  const answer = evidence(
    { cwd: directory, ...session, resources: { pharo: { images: ["called", "gone"] } } },
    { release, claudeDir: claudeWithPlugin(directory), plexus: plexusAnswering({ list: images, logs }, asked) },
  );
  assert.equal(answer.source, "pharo-agent");
  assert.deepEqual(
    answer.sections.map((section) => [section.title, section.facts ?? section.text]),
    [
      [
        "Versions",
        [
          ["pharo-agent plugin", "1.8.0, updated 2026-11-01 08:00 UTC"],
          ["PLexus", "1.8.0"],
          ["pharo-agent report", "2.0.0"],
        ],
      ],
      ["Images", [["In the project", "7"], ["Used while it ran", "dev, probe, crashed, called"]]],
      [
        "Image dev",
        [
          ["State", "running"],
          ["Pharo", "14.0"],
          ["Template", "Pharo 14.0 - 64bit (stable)"],
          ["MCP", "4.10.1"],
          ["Last used", "2026-11-03 09:00 UTC"],
        ],
      ],
      ["Image probe", [["State", "stopped"], ["MCP", "loaded by a script"], ["Last used", "2026-11-03 14:10 UTC"]]],
      [
        "Image crashed",
        [["State", "stopped"], ["Last used", "2026-10-02 09:00 UTC"], ["PharoDebug.log", "too long: read from 2026-11-03 14:10 UTC on"]],
      ],
      ["Image crashed: PharoDebug.log", "Error: boom\n3 November 2026 3:20:00 pm\n\n[2 earlier entries left out]"],
      ["Image crashed: the end of what the start at 2026-11-03 14:15 UTC printed", "stderr:\nsegmentation fault"],
      ["Image called", [["State", "stopped"], ["Last used", "2026-10-05 09:00 UTC"]]],
    ],
  );
  // The images and their logs from this release's PLexus, the logs for the
  // session's range and a margin.
  assert.deepEqual(asked, [
    ["1.9.0", ["image", "list"]],
    ["1.9.0", ["image", "logs", "--from", "2026-11-03T13:59:00.000Z", "--to", "2026-11-03T14:35:00.000Z"]],
  ]);
});

test("an image copied from another says the MCP it kept, by its version when known", (t) => {
  const directory = temporary(t);
  const copies = [
    image({ name: "copy", state: "stopped", running: false, mcp: { source: "image", version: "4.9.0" }, lastUsed: "2026-11-03T14:10:00.000Z" }),
    image({ name: "older-copy", state: "stopped", running: false, mcp: { source: "image" }, lastUsed: "2026-11-03T14:20:00.000Z" }),
  ];
  const answer = evidence({ cwd: directory, ...session }, { release, claudeDir: directory, plexus: plexusAnswering({ list: copies, logs: [] }) });
  assert.deepEqual(
    answer.sections.filter((section) => section.title.startsWith("Image ")).map((section) => [section.title, section.facts?.[1]]),
    [
      ["Image copy", ["MCP", "4.9.0"]],
      ["Image older-copy", ["MCP", "kept from the image it was copied from"]],
    ],
  );
});

test("the evidence says what it could not read, and is still given", (t) => {
  const directory = temporary(t);
  const facts = (answer) => Object.fromEntries(answer.sections.map((section) => [section.title, Object.fromEntries(section.facts)]));
  const claudeDir = path.join(directory, "no-claude");

  assert.deepEqual(
    facts(evidence({ cwd: "", ...session }, { release, claudeDir, plexus: plexusAnswering({}) })),
    {
      Versions: { "pharo-agent plugin": "not installed in Claude Code", PLexus: "unknown", "pharo-agent report": "2.0.0" },
      Images: { "Not read": "the session names no folder" },
    },
  );
  // A folder deleted since still names the project's images.
  const gone = path.join(directory, "gone");
  const projects = [];
  const listing = plexusAnswering({ list: ({ project }) => (projects.push(project), []), logs: [] });
  assert.deepEqual(facts(evidence({ cwd: gone, ...session }, { release, claudeDir, plexus: listing })).Images, {
    "In the project": "0",
    "Used while it ran": "none",
  });
  assert.deepEqual(projects, [gone]);
  const noList = plexusAnswering({ list: new Error("npm error 404 Not Found") });
  assert.deepEqual(facts(evidence({ cwd: directory, ...session }, { release, claudeDir, plexus: noList })).Images, {
    "PLexus did not list them": "npm error 404 Not Found",
  });
  // A release npm cannot fetch lists them with the session's PLexus, cached.
  const offline = ({ version }) => {
    if (version === release.plexus) {
      throw new Error("npm error network request failed");
    }
    return images.slice(0, 1);
  };
  const withPlugin = { release, claudeDir: claudeWithPlugin(directory) };
  const asked = [];
  assert.deepEqual(facts(evidence({ cwd: directory, ...session }, { ...withPlugin, plexus: plexusAnswering({ list: offline, logs: offline }, asked) })).Images, {
    "In the project": "1",
    "Used while it ran": "dev",
    "Logs not read": "npm error network request failed",
  });
  // Not asked for the logs again, to fail after as long a wait.
  assert.deepEqual(asked.map(([version, args]) => [version, args[1]]), [["1.9.0", "list"], ["1.8.0", "list"]]);
  const noLogs = plexusAnswering({ list: images.slice(0, 1), logs: new Error("plexus: Unknown image command logs") });
  assert.deepEqual(facts(evidence({ cwd: directory, ...session }, { release, claudeDir, plexus: noLogs })).Images, {
    "In the project": "1",
    "Used while it ran": "dev",
    "Logs not read": "plexus: Unknown image command logs",
  });
});

test("the install is the session's project's, else the user's, and runs the PLexus its server names", (t) => {
  const directory = temporary(t);
  const claude = claudeWithPlugin(directory);
  const record = path.join(claude, "plugins", "installed_plugins.json");
  const installs = JSON.parse(fs.readFileSync(record, "utf8"));
  const project = path.join(directory, "work", "lab");
  installs.plugins["pharo-agent@evref-bl"].push({ scope: "project", projectPath: project, installPath: "/nowhere", version: "1.7.0" });
  fs.writeFileSync(record, JSON.stringify(installs));

  assert.equal(installedPlugin(claude, path.join(project, "sub")).version, "1.7.0");
  assert.equal(installedPlugin(claude, path.join(directory, "work", "lab-two")).version, "1.8.0");
  assert.equal(plexusPin(installedPlugin(claude, directory).installPath), "1.8.0");
  // A project's install named with a trailing separator is still its own.
  installs.plugins["pharo-agent@evref-bl"][1].projectPath = project + path.sep;
  fs.writeFileSync(record, JSON.stringify(installs));
  assert.equal(installedPlugin(claude, project).version, "1.7.0");
  // The nearest of nested projects' installs, whatever their order.
  installs.plugins["pharo-agent@evref-bl"].unshift({ scope: "local", projectPath: path.join(directory, "work"), installPath: "/nowhere", version: "1.6.0" });
  fs.writeFileSync(record, JSON.stringify(installs));
  assert.equal(installedPlugin(claude, path.join(project, "sub")).version, "1.7.0");
  assert.equal(installedPlugin(claude, path.join(directory, "work", "other")).version, "1.6.0");
  installs.plugins["pharo-agent@evref-bl"].shift();
  // This marketplace's before another's plugin of the same name.
  installs.plugins = { "pharo-agent@elsewhere": [{ scope: "user", installPath: "/nowhere", version: "0.1.0" }], ...installs.plugins };
  fs.writeFileSync(record, JSON.stringify(installs));
  assert.equal(installedPlugin(claude, directory).version, "1.8.0");
  delete installs.plugins["pharo-agent@elsewhere"];
  // Another project's install alone is not this one's.
  installs.plugins["pharo-agent@evref-bl"].shift();
  fs.writeFileSync(record, JSON.stringify(installs));
  assert.equal(installedPlugin(claude, directory), undefined);
  assert.equal(plexusPin("/nowhere"), undefined);
});

test("an install's PLexus is the one it pins, or the one it carried, and only a version", (t) => {
  const directory = temporary(t);
  // A release that ran the PLexus in its node_modules.
  const carried = path.join(directory, "1.6.0");
  fs.mkdirSync(path.join(carried, "node_modules", "@evref-bl", "plexus"), { recursive: true });
  fs.writeFileSync(path.join(carried, ".mcp.json"), JSON.stringify({ mcpServers: { pharo: { command: "node", args: ["${CLAUDE_PLUGIN_ROOT}/node_modules/@evref-bl/plexus/dist/cli.js", "mcp"] } } }));
  fs.writeFileSync(path.join(carried, "node_modules", "@evref-bl", "plexus", "package.json"), JSON.stringify({ version: "1.6.0" }));
  assert.equal(plexusPin(carried), "1.6.0");
  // A pin that is not a version would be run as part of a command line.
  const odd = path.join(directory, "odd");
  fs.mkdirSync(odd);
  fs.writeFileSync(path.join(odd, ".mcp.json"), JSON.stringify({ mcpServers: { pharo: { command: "npx", args: ["@evref-bl/plexus@1.8.0&calc", "mcp"] } } }));
  assert.equal(plexusPin(odd), undefined);
});

test("a command that answered nothing is said by its error, not Node's version", () => {
  const crash = "file:///x/cli.js:12\n  throw error;\n  ^\n\nSyntaxError: store.json is not valid JSON\n    at JSON.parse\n\nNode.js v26.0.0\n";
  assert.equal(whatFailed(crash, 1), "SyntaxError: store.json is not valid JSON");
  assert.equal(whatFailed("plexus: Unknown image command logs\n\nUsage: plexus image …\n", 2), "plexus: Unknown image command logs");
  const notFound = [
    "npm error code E404",
    "npm error 404 Not Found - GET https://registry.npmjs.org/@evref-bl%2fplexus - Not found",
    "npm error 404",
    "npm error A complete log of this run can be found in: /x/debug-0.log",
  ];
  assert.equal(whatFailed(notFound.join("\n"), 1), notFound[1]);
  assert.equal(whatFailed("npm error code E404\nnpm error A complete log …\n", 1), "npm error code E404");
  assert.equal(whatFailed("", 3), "exit status 3");
});

/** The name the environment gives PATH, which Windows writes Path. */
const pathName = Object.keys(process.env).find((name) => name.toUpperCase() === "PATH") ?? "PATH";

/** A folder holding an npx that runs `script`, a Node script, with the arguments it is given. */
function fakeNpx(directory, script) {
  const bin = path.join(directory, "bin");
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, "npx.js"), script);
  if (process.platform === "win32") {
    fs.writeFileSync(path.join(bin, "npx.cmd"), `@"${process.execPath}" "%~dp0npx.js" %*\r\n`);
  } else {
    fs.writeFileSync(path.join(bin, "npx"), `#!/bin/sh\nexec "${process.execPath}" "$(dirname "$0")/npx.js" "$@"\n`, { mode: 0o755 });
  }
  return bin;
}

test("PLexus runs through npx in the home folder, for the project its variable names", (t) => {
  const directory = temporary(t);
  // An npx that answers what it was given.
  const bin = fakeNpx(
    directory,
    "console.log(JSON.stringify([{ args: process.argv.slice(2), project: process.env.PHARO_AGENT_REPORT_PROJECT, cwd: process.cwd(), npmPackage: process.env.npm_config_package, scope: process.env.PLEXUS_SCOPE, long: 'x'.repeat(2 ** 21) }]));\n",
  );
  const saved = { [pathName]: process.env[pathName], npm_config_package: process.env.npm_config_package, PLEXUS_SCOPE: process.env.PLEXUS_SCOPE };
  process.env[pathName] = bin + path.delimiter + saved[pathName];
  // What npx, and a shell set for PLexus, would pass down.
  process.env.npm_config_package = "@evref-bl/pharo-agent";
  process.env.PLEXUS_SCOPE = "sandbox";
  t.after(() => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
  });

  const project = path.join(directory, "gone", "a project's folder");
  // An argument a shell would read otherwise is never run.
  assert.throws(() => runPlexus("1.9.0&calc", project, ["image", "list"]), /npx is given "@evref-bl\/plexus@1\.9\.0&calc"/);
  const [{ long, ...answer }] = runPlexus("1.9.0", project, ["image", "list"]);
  // An answer past the default megabyte is read whole.
  assert.equal(long.length, 2 ** 21);
  assert.deepEqual(answer, {
    args: ["--yes", "--prefer-offline", "@evref-bl/plexus@1.9.0", "image", "list", "--project-env", "PHARO_AGENT_REPORT_PROJECT"],
    project,
    cwd: fs.realpathSync(os.homedir()),
  });
});

test("an install record with a date it cannot read is said as it is", (t) => {
  const directory = temporary(t);
  const claude = claudeWithPlugin(directory);
  const record = path.join(claude, "plugins", "installed_plugins.json");
  fs.writeFileSync(record, fs.readFileSync(record, "utf8").replace("2026-11-01T08:00:00.000Z", "garbage"));
  const answer = evidence({ cwd: "", ...session }, { release, claudeDir: claude, plexus: plexusAnswering({}) });
  assert.deepEqual(answer.sections[0].facts?.[0], ["pharo-agent plugin", "1.8.0, updated garbage"]);
});

test("pharo-agent report is the timeline's report command, named after the plugin", () => {
  const run = spawnSync(process.execPath, [path.join(root, "src", "cli.js"), "report", "--help"], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stderr, "");
  assert.match(run.stdout, /^usage: pharo-agent report \[--session ID\]/);
  assert.match(run.stdout, /\n {2}--keep PARTS /);
  assert.ok(run.stdout.includes(`report-<id>.html in ${path.join(os.homedir(), reportsFolder)}.`), run.stdout);
  assert.doesNotMatch(run.stdout, /current folder/);
  const wrong = spawnSync(process.execPath, [path.join(root, "src", "cli.js"), "report", "--host", "codex"], { encoding: "utf8" });
  assert.equal(wrong.status, 2);
  assert.match(wrong.stderr, /^pharo-agent report: no option --host; --help says more$/m);
});

test("a session's page goes in the home folder's reports folder, unless --out names a file, ~ being the home folder", () => {
  const home = path.join(os.tmpdir(), "home");
  const reports = path.join(home, reportsFolder);
  const here = (file) => path.resolve(file);
  assert.deepEqual(reportArguments(["--session", "latest"], home), { args: ["--session", "latest"], help: false, folder: reports });
  assert.deepEqual(reportArguments(["--session=ab", "--keep", "fails", "--out", "~/r.html"], home), {
    args: ["--session=ab", "--keep", "fails", "--out", path.join(home, "r.html")],
    help: false,
    folder: undefined,
  });
  assert.deepEqual(reportArguments(["--out=~", "--session", "ab", "--evidence", "e.json", "--evidence=~/f.json"], home).args, [
    `--out=${home}`,
    "--session",
    "ab",
    "--evidence",
    here("e.json"),
    `--evidence=${path.join(home, "f.json")}`,
  ]);
  // A name that only starts with ~ is a file's in the current folder.
  assert.deepEqual(reportArguments(["--session", "ab", "--out", "~r.html"], home).args.at(-1), here("~r.html"));
  // Without a session, the command lists the recent ones, or says what is
  // missing. Asked for help, it names the folder and makes nothing.
  assert.equal(reportArguments([], home).folder, undefined);
  assert.deepEqual(reportArguments(["--session", "ab", "-h"], home), { args: ["--session", "ab", "-h"], help: true, folder: reports });
});

const sessionId = "aaaa1111-2222-3333-4444-555566667777";

/**
 * Claude Code's folder holding one session of the fixture's, in `cwd` when
 * it names one, from 14:00 on 3 November 2026: a prompt, then `calls`, each
 * a tool's name and arguments, answered, then an answer.
 * @param {string} directory
 * @param {{ cwd?: string, calls?: Array<[string, object]> }} [session]
 */
function claudeWithSession(directory, { cwd, calls = [] } = {}) {
  const claude = path.join(directory, "claude");
  const transcripts = path.join(claude, "projects", "-fixture-project");
  fs.mkdirSync(transcripts, { recursive: true });
  let second = 0;
  const record = (type, message) => ({
    type,
    uuid: `u${second}`,
    sessionId,
    ...(cwd ? { cwd } : {}),
    timestamp: new Date(Date.parse("2026-11-03T14:00:00.000Z") + 1000 * second++).toISOString(),
    message,
  });
  const assistant = (content) => ({ id: `m${second}`, model: "claude-opus-4-5-20251101", role: "assistant", content, usage: { input_tokens: 1, output_tokens: 1 } });
  const records = [
    record("user", { role: "user", content: "The fixture's prompt" }),
    ...calls.flatMap(([name, input], index) => [
      record("assistant", assistant([{ type: "tool_use", id: `toolu_${index}`, name, input }])),
      record("user", { role: "user", content: [{ type: "tool_result", tool_use_id: `toolu_${index}`, content: "2" }] }),
    ]),
    record("assistant", assistant([{ type: "text", text: "The fixture's answer" }])),
  ];
  fs.writeFileSync(path.join(transcripts, `${sessionId}.jsonl`), records.map((line) => JSON.stringify(line)).join("\n"));
  return claude;
}

/** `pharo-agent report` run in `cwd`, with a home folder and Claude Code's folder of the test's, and PLexus's settings apart from the user's. */
function reportIn(directory, cwd, args, env = {}) {
  return spawnSync(process.execPath, [path.join(root, "src", "cli.js"), "report", ...args], {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      HOME: path.join(directory, "home"),
      USERPROFILE: path.join(directory, "home"),
      CLAUDE_CONFIG_DIR: path.join(directory, "claude"),
      XDG_CONFIG_HOME: path.join(directory, "config"),
      PLEXUS_HOME: path.join(directory, "plexus"),
      ...env,
    },
  });
}

/** The data a report's page holds, packed in it. */
function pageData(page) {
  const packed = fs.readFileSync(page, "utf8").split('<script type="text/plain" id="data">')[1];
  return JSON.parse(zlib.gunzipSync(Buffer.from(packed.slice(0, packed.indexOf("</script>")), "base64")).toString("utf8"));
}

test("pharo-agent report writes a session's page in the home folder, not the project", (t) => {
  const directory = temporary(t);
  const project = path.join(directory, "project");
  fs.mkdirSync(project);
  // A session that names no folder, so PLexus is not run.
  const claude = claudeWithSession(directory);
  // Claude Code's folder named from where the command runs.
  const run = reportIn(directory, project, ["--session", "aaaa"], { CLAUDE_CONFIG_DIR: path.relative(project, claude) });
  assert.equal(run.status, 0, run.stderr);
  const page = path.join(directory, "home", reportsFolder, "report-aaaa1111.html");
  assert.ok(fs.existsSync(page), run.stderr);
  assert.match(run.stderr, /^wrote .*report-aaaa1111\.html /m);
  assert.doesNotMatch(run.stderr, /Warning/);
  assert.deepEqual(fs.readdirSync(project), []);
});

test("pharo-agent report gives the timeline the reports folder, never changing the current folder", async (t) => {
  const directory = temporary(t);
  claudeWithSession(directory);
  const home = path.join(directory, "home");
  const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR };
  Object.assign(process.env, { HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: path.join(directory, "claude") });
  t.after(() => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
  });
  const here = process.cwd();
  t.mock.method(process, "chdir", () => {
    throw new Error("the report changed the current folder");
  });
  /** @type {string[]} */
  const said = [];
  t.mock.method(process.stderr, "write", (/** @type {string} */ text) => said.push(String(text)) > 0);
  const status = await runReport(["--session", "aaaa"]);
  assert.equal(status, 0, said.join(""));
  assert.equal(process.cwd(), here);
  assert.ok(fs.existsSync(path.join(home, reportsFolder, "report-aaaa1111.html")), said.join(""));
});

test("pharo-agent report says where it cannot write the page, and what to do", (t) => {
  const directory = temporary(t);
  claudeWithSession(directory);
  // A home folder that is a file holds no folder.
  fs.writeFileSync(path.join(directory, "home"), "");
  const run = reportIn(directory, directory, ["--session", "aaaa"]);
  assert.equal(run.status, 1);
  assert.match(run.stderr, /^pharo-agent report: cannot write the page in .*pharo-agent-reports: .*; --out names another file\n$/);
});

test("pharo-agent report holds what PLexus says of the images the session called", (t) => {
  const directory = temporary(t);
  const project = path.join(directory, "project");
  fs.mkdirSync(project);
  claudeWithSession(directory, { cwd: project, calls: [["mcp__plugin_pharo-agent_pharo__evaluate", { image: "copy", code: "1 + 1" }]] });
  // Used long before the session, and called in it.
  const listed = [image({ name: "copy", state: "stopped", running: false, mcp: { source: "image", version: "4.9.0" }, lastUsed: "2026-10-01T09:00:00.000Z" })];
  const bin = fakeNpx(
    directory,
    `console.log(JSON.stringify(process.argv.includes("logs") ? [] : process.env.PHARO_AGENT_REPORT_PROJECT === ${JSON.stringify(project)} ? ${JSON.stringify(listed)} : []));\n`,
  );
  const run = reportIn(directory, project, ["--session", "aaaa"], { [pathName]: bin + path.delimiter + process.env[pathName] });
  assert.equal(run.status, 0, run.stderr);
  const sections = pageData(path.join(directory, "home", reportsFolder, "report-aaaa1111.html")).evidence;
  assert.deepEqual(sections.find((section) => section.title === "Images")?.facts.slice(0, 2), [
    ["In the project", "1"],
    ["Used while it ran", "copy"],
  ]);
  assert.deepEqual(sections.find((section) => section.title === "Image copy")?.facts, [
    ["State", "stopped"],
    ["MCP", "4.9.0"],
    ["Last used", "2026-10-01 09:00 UTC"],
  ]);
});
