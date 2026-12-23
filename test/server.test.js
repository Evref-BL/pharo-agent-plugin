import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { serverCommand, thisRelease } from "../src/install.js";
import { commandLine } from "../src/npx.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { plexus } = thisRelease();

/** The server one of the plugin's files declares. */
function declared(file) {
  const { command, args } = JSON.parse(fs.readFileSync(path.join(root, "plugin", file), "utf8")).mcpServers.pharo;
  return [command, ...args];
}

/** The commands that start the server: what the plugin declares, and what an install writes. */
const commands = {
  "plugin/.mcp.json": declared(".mcp.json"),
  "plugin/mcp.json": declared("mcp.json"),
  "plugin/mcp_config.json": declared("mcp_config.json"),
  "an install, for a host that starts it in the project": serverCommand(plexus),
  "an install, for another host": serverCommand(plexus, { project: false }),
};

/** A registry that answers nobody, which npm gives up on at once. */
const noRegistry = "registry=http://127.0.0.1:9/\nfetch-retries=0\n";
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

/** The package of a PLexus checkout that is not built: its command is not there yet. */
const unbuilt = json({ name: "@evref-bl/plexus", version: plexus, bin: { plexus: "dist/cli.js" } });

/**
 * Projects whose files npx reads when it runs in them, each of which stopped
 * the server, or ran something else in its place, while npx took the project
 * for its own.
 */
const breaking = {
  "a PLexus checkout that is not built": {
    "package.json": json({ name: "plexus", version: plexus, private: true, workspaces: ["packages/plexus"] }),
    "packages/plexus/package.json": unbuilt,
  },
  "the package of that checkout": { "package.json": unbuilt },
  "a PLexus of its own, at the release the plugin pins": {
    "package.json": json({ name: "app" }),
    "node_modules/@evref-bl/plexus/package.json": json({ name: "@evref-bl/plexus", version: plexus, bin: { plexus: "cli.js" } }),
    "node_modules/@evref-bl/plexus/cli.js": "#!/usr/bin/env node\nprocess.exit(9);\n",
  },
  "devEngines that refuse npm": {
    "package.json": json({ name: "app", devEngines: { packageManager: { name: "pnpm", onFail: "error" } } }),
  },
  "a registry without PLexus": { "package.json": json({ name: "app" }), ".npmrc": noRegistry },
  "a registry, and no package.json": { ".npmrc": noRegistry, "node_modules/.keep": "" },
  "a shell that is not here": { "package.json": json({ name: "app" }), ".npmrc": "script-shell=/no/such/shell\n" },
  "Node options of its own": { "package.json": json({ name: "app" }), ".npmrc": "node-options=--require=./no-such-setup.cjs\n" },
  "releases of before a date": { "package.json": json({ name: "app" }), ".npmrc": "before=2020-01-01\n" },
  "npm set to run in every workspace": { "package.json": json({ name: "app" }), ".npmrc": "workspaces=true\n" },
};

/** The npm settings and cache of the user who runs the tests, for a server with another home folder. */
const userSettings = {
  npm_config_userconfig: path.join(os.homedir(), ".npmrc"),
  ...(process.platform !== "win32" && { npm_config_cache: path.join(os.homedir(), ".npm") }),
};

/** A folder of its own for a test, removed after it, with a project of the given name and files. */
function scratch(t, name, files = {}) {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pharo-agent-server-")));
  // On Windows, a folder a process ran in is freed a little after its end.
  t.after(() => fs.rmSync(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  const project = path.join(directory, name);
  fs.mkdirSync(project);
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(project, file)), { recursive: true });
    fs.writeFileSync(path.join(project, file), text);
  }
  return { home: path.join(directory, "home"), project };
}

/**
 * Puts an image named `probe` in the store, as one a project named `name`
 * made before a project's path counted: the server lists it for that project
 * and no other.
 */
function putImage(home, name) {
  const image = `${name.replaceAll(" ", "_")}-probe`;
  const directory = path.join(home, "profiles", "images", image);
  fs.mkdirSync(directory, { recursive: true });
  for (const extension of ["image", "changes"]) {
    fs.writeFileSync(path.join(directory, `${image}.${extension}`), "");
  }
}

/** A PATH without the folders npm adds for a script, where this repository's own PLexus is. */
function withoutPackages(folders) {
  return folders
    .split(path.delimiter)
    .filter((folder) => !folder.endsWith(path.join("node_modules", ".bin")))
    .join(path.delimiter);
}

/**
 * Starts the server `command` names in the project, as a host that starts it
 * there does, with the project in the variables Claude Code and Copilot set.
 * npx runs with the user's settings and PATH, without what the npm that runs
 * the tests adds to them. PLexus keeps its files in `home`, away from the
 * images and the settings a user has. `env` sets other variables.
 */
function startServer([command, ...args], { home, project, env = {} }) {
  const environment = Object.fromEntries(
    Object.entries(process.env)
      .filter(([name]) => !/^(npm_|OTEL_|PLEXUS_)/i.test(name))
      .map(([name, value]) => [name, /^path$/i.test(name) ? withoutPackages(value) : value]),
  );
  const options = {
    cwd: project,
    env: {
      ...environment,
      CLAUDE_PROJECT_DIR: project,
      COPILOT_SESSION_CWD: project,
      PLEXUS_HOME: home,
      XDG_CONFIG_HOME: home,
      ...env,
    },
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  };
  // npx is a script on Windows, which a host runs through cmd.
  return process.platform === "win32"
    ? spawn(process.env.ComSpec ?? "cmd.exe", ["/d", "/s", "/c", command, ...args], options)
    : spawn(command, args, options);
}

/** Starts the server and has `use` ask it, then ends it as a host does, by closing its input. */
async function withServer(command, place, use) {
  const server = startServer(command, place);
  const pending = new Map();
  let said = "";
  server.stderr.on("data", (data) => (said += data));
  server.stdin.on("error", () => {});
  createInterface({ input: server.stdout }).on("line", (line) => {
    const message = JSON.parse(line);
    pending.get(message.id)?.(message);
  });
  const closed = new Promise((resolve) => server.on("close", resolve));
  // A server that exits or never answers fails the test rather than hangs it.
  const ended = closed.then((code) => {
    throw new Error(`the server exited with ${code}: ${said}`);
  });
  ended.catch(() => {});
  let next = 0;
  const send = (message) => server.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  const ask = (method, params) => {
    const id = ++next;
    // The first start on a machine fetches PLexus.
    const late = new Promise((_resolve, reject) => setTimeout(() => reject(new Error(`no answer to ${method}: ${said}`)), 90_000).unref());
    const answered = new Promise((resolve) => pending.set(id, resolve));
    send({ id, method, params });
    return Promise.race([answered, ended, late]);
  };
  try {
    const { result } = await ask("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "plugin-test", version: "1.0.0" },
    });
    send({ method: "notifications/initialized" });
    return await use(ask, result);
  } finally {
    server.stdin.end();
    await closed;
  }
}

/** Checks that the pinned PLexus answers, for the project it was started for. */
async function answersFor(command, place) {
  await withServer(command, place, async (ask, { serverInfo }) => {
    assert.deepEqual([serverInfo.name, serverInfo.version], ["plexus", plexus]);
    // Started with no project, the server asks a host without roots for it.
    const named = command.some((arg) => arg.startsWith("--project"));
    const { result } = await ask("tools/call", { name: "image_list", arguments: named ? {} : { project: place.project } });
    assert.equal(result.isError, undefined, result.content[0].text);
    assert.match(result.content[0].text, /\bprobe\b/);
  });
}

test("the declared server serves the image tools and the instructions", async (t) => {
  await withServer(commands["plugin/.mcp.json"], scratch(t, "My Project"), async (ask, initialized) => {
    assert.match(initialized.instructions, /Search these tools for any Pharo, Smalltalk, Tonel or \.st work\./);
    const { result } = await ask("tools/list", {});
    assert.deepEqual(
      result.tools.map((tool) => tool.name),
      ["image_templates", "image_create", "image_start", "image_stop", "image_delete", "image_list"],
    );
  });
});

for (const [name, command] of Object.entries(commands)) {
  test(`the server starts in a PLexus checkout that is not built, for its project: ${name}`, async (t) => {
    const place = scratch(t, "PLexus", breaking["a PLexus checkout that is not built"]);
    putImage(place.home, "PLexus");
    await answersFor(command, place);
  });
}

for (const [name, files] of Object.entries({ "nothing in it": {}, ...breaking })) {
  test(`the plugin's server starts whatever npx would read in the project: ${name}`, async (t) => {
    const place = scratch(t, "My Project", files);
    putImage(place.home, "My Project");
    await answersFor(commands["plugin/.mcp.json"], place);
  });
}

// The folder npx is given in place of the project may be no project either.
for (const [name, command] of Object.entries(commands)) {
  test(`the server starts for a home folder inside a project that breaks npx: ${name}`, async (t) => {
    const place = scratch(t, "My Project");
    const around = path.dirname(place.project);
    for (const [file, text] of Object.entries({ ...breaking["a PLexus checkout that is not built"], ".npmrc": noRegistry })) {
      fs.mkdirSync(path.dirname(path.join(around, file)), { recursive: true });
      fs.writeFileSync(path.join(around, file), text);
    }
    fs.mkdirSync(place.home);
    putImage(place.home, "My Project");
    await answersFor(command, { ...place, env: { HOME: place.home, USERPROFILE: place.home, ...userSettings } });
  });
}

test("the server starts in a project a drive letter stands for", { skip: process.platform !== "win32" && "Windows has drive letters" }, async (t) => {
  const { home, project } = scratch(t, "PLexus", breaking["a PLexus checkout that is not built"]);
  const drive = [..."PQRSTUVW"].map((letter) => `${letter}:`).find((name) => !fs.existsSync(`${name}\\`));
  assert.equal(spawnSync("subst", [drive, project]).status, 0);
  t.after(() => spawnSync("subst", [drive, "/d"]));
  await withServer(commands["plugin/.mcp.json"], { home, project: `${drive}\\` }, async (_ask, { serverInfo }) => {
    assert.deepEqual([serverInfo.name, serverInfo.version], ["plexus", plexus]);
  });
});

test("the server starts whatever npm files are in the folder npx is given in the project's place", async (t) => {
  const place = scratch(t, "My Project");
  putImage(place.home, "My Project");
  const instead = path.dirname(place.project);
  fs.writeFileSync(path.join(instead, ".npmrc"), noRegistry);
  fs.writeFileSync(path.join(instead, "package.json"), breaking["devEngines that refuse npm"]["package.json"]);
  for (const command of Object.values(commands)) {
    // No test writes at the root of a drive: its stand-in is given in its place.
    assert.equal(command.filter((word) => word === "--prefix=~//").length, 1);
    await answersFor(command.map((word) => (word === "--prefix=~//" ? `--prefix=${instead}` : word)), place);
  }
});

test("the server starts in a host that reads a word that starts with ~/ as a path in the home folder", async (t) => {
  // The home folder is a project that breaks npx, should a host give it in the place of `~//`.
  const { home, project } = scratch(t, "My Project");
  for (const [file, text] of Object.entries(breaking["a PLexus checkout that is not built"])) {
    fs.mkdirSync(path.dirname(path.join(home, file)), { recursive: true });
    fs.writeFileSync(path.join(home, file), text);
  }
  putImage(home, "My Project");
  for (const command of Object.values(commands)) {
    // As VS Code does with every argument of a server.
    const expanded = command.map((word) => word.replace(/^~(?=$|[/\\])/, () => home));
    await answersFor(expanded, { home, project, env: { HOME: home, USERPROFILE: home, ...userSettings } });
  }
});

test("the command an install prints starts the server from a shell", { skip: process.platform === "win32" && "no sh" }, async (t) => {
  const { home, project } = scratch(t, "My Project");
  // A shell that expanded `~//` would give npx this home folder.
  for (const [file, text] of Object.entries(breaking["a PLexus checkout that is not built"])) {
    fs.mkdirSync(path.dirname(path.join(home, file)), { recursive: true });
    fs.writeFileSync(path.join(home, file), text);
  }
  putImage(home, "My Project");
  const printed = commandLine(serverCommand(plexus, { project: false }));
  await answersFor(["sh", "-c", printed], { home, project, env: { HOME: home, ...userSettings } });
});
