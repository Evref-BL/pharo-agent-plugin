// @ts-check
// pharo-agent report: the timeline's report of a session, with what the
// Pharo tools say of the machine as its evidence: this plugin's install, the
// PLexus it runs, and what PLexus knows of the session's images and logs.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { report } from "@evref-bl/coding-agent-timeline";
import { thisRelease } from "./install.js";
import { npx } from "./npx.js";

/** @import { ImageInfo, ImageLogs, ImageMcp } from "@evref-bl/plexus" */

export const command = "pharo-agent report";

/** The folder of the home folder a report goes in when --out names no file: outside any project, so that none commits it. */
export const reportsFolder = "pharo-agent-reports";

/** Reads a session's logs from a minute before it to five after it: an error that stopped it is logged as it ends. */
const before = 60;
const after = 300;

/**
 * Runs the report command; answers its exit status. The page goes in the
 * reports folder unless --out names a file, which the timeline writes in the
 * current folder.
 * @param {string[]} argv
 */
export async function runReport(argv) {
  const { args, folder, help } = reportArguments(argv, os.homedir());
  const run = () => report(args, { command, plugins: ["pharo"], evidence: (range) => evidence(range) });
  if (help) {
    const status = await run();
    if (status === 0) {
      process.stdout.write(
        `\n${command} writes it in the ${reportsFolder} folder of your home\nfolder rather than the current one, so that no project holds it. In --out, ~\nis your home folder.\n`,
      );
    }
    return status;
  }
  if (folder === undefined) {
    return run();
  }
  // The timeline writes the page in the current folder, so the command moves
  // to the reports folder until the timeline takes it as an option
  // (Evref-BL/coding-agent-timeline#29). Claude Code's folder, where the
  // timeline finds the session, is named from where the command ran.
  if (process.env.CLAUDE_CONFIG_DIR) {
    process.env.CLAUDE_CONFIG_DIR = path.resolve(process.env.CLAUDE_CONFIG_DIR);
  }
  const here = process.cwd();
  try {
    fs.mkdirSync(folder, { recursive: true });
    process.chdir(folder);
  } catch (error) {
    process.stderr.write(`${command}: cannot write the page in ${folder}: ${error.message}; --out names another file\n`);
    return 1;
  }
  try {
    return await run();
  } finally {
    process.chdir(here);
  }
}

/** The timeline's options that take a value, which would otherwise be read as arguments. */
const valued = Object.fromEntries(
  ["session", "from", "to", "keep", "evidence", "plugin", "out"].map((name) => [name, { type: /** @type {const} */ ("string"), multiple: true }]),
);

/**
 * The report command's arguments as the timeline is to read them, with a
 * leading `~` in a file's name read as `home`, which cmd and PowerShell 5.1
 * leave as it is, and the folder to build the page in: the home folder's
 * reports folder for a session's page that --out does not place.
 * @param {string[]} argv
 * @param {string} home
 */
export function reportArguments(argv, home) {
  const { tokens } = parseArgs({
    args: argv,
    options: { ...valued, help: { type: "boolean", short: "h" } },
    strict: false,
    allowPositionals: true,
    tokens: true,
  });
  const args = [...argv];
  const named = new Set();
  for (const token of tokens) {
    if (token.kind !== "option") {
      continue;
    }
    named.add(token.name);
    if ((token.name === "out" || token.name === "evidence") && token.value !== undefined) {
      const file = path.resolve(withHome(token.value, home));
      if (token.inlineValue) {
        args[token.index] = `${token.rawName}=${file}`;
      } else {
        args[token.index + 1] = file;
      }
    }
  }
  const help = named.has("help");
  return { args, help, folder: named.has("session") && !named.has("out") && !help ? path.join(home, reportsFolder) : undefined };
}

/** @param {string} file @param {string} home */
function withHome(file, home) {
  const tilde = process.platform === "win32" ? /^~(?=$|[\\/])/ : /^~(?=$|\/)/;
  return tilde.test(file) ? home + file.slice(1) : file;
}

/**
 * What the Pharo tools say of the machine for a session that ran in `cwd`
 * from `start` to `end`, in seconds since the epoch, calling the images in
 * `resources.pharo.images`: the versions, the project's images the session
 * used, and what they logged then.
 * @param {{ cwd?: string, start: number, end: number, resources?: { pharo?: { images?: string[] } } }} range
 * @param {{ release?: { version: string, plexus: string }, claudeDir?: string, plexus?: typeof runPlexus }} [options]
 */
export function evidence(
  { cwd, start, end, resources },
  { release = thisRelease(), claudeDir = claudeConfigDir(), plexus = runPlexus } = {},
) {
  const installed = installedPlugin(claudeDir, cwd);
  const pinned = installed ? plexusPin(installed.installPath) : undefined;
  /** @type {Array<{ title: string, facts?: string[][], text?: string }>} */
  const sections = [
    {
      title: "Versions",
      facts: [
        [
          "pharo-agent plugin",
          installed
            ? `${installed.version}${installed.lastUpdated ? `, updated ${minute(installed.lastUpdated)}` : ""}`
            : "not installed in Claude Code",
        ],
        ["PLexus", pinned ?? "unknown"],
        ["pharo-agent report", release.version],
      ],
    },
  ];
  const answer = { source: "pharo-agent", sections };
  if (!cwd) {
    sections.push({ title: "Images", facts: [["Not read", "the session names no folder"]] });
    return answer;
  }

  // The images as this release's PLexus lists them, the one that reads their
  // logs; else as the one the session ran, which npx has cached.
  /** @type {ImageInfo[] | undefined} */
  let images;
  let unread;
  try {
    images = plexus(release.plexus, cwd, ["image", "list"]);
  } catch (error) {
    try {
      images = pinned && pinned !== release.plexus ? plexus(pinned, cwd, ["image", "list"]) : undefined;
    } catch {
      // The first failure says why.
    }
    if (!images) {
      sections.push({ title: "Images", facts: [["PLexus did not list them", error.message]] });
      return answer;
    }
    // This release's would fail again, after as long a wait.
    unread = error.message;
  }
  /** @type {ImageLogs[]} */
  let logs = [];
  if (!unread) {
    try {
      logs = plexus(release.plexus, cwd, ["image", "logs", "--from", iso(start - before), "--to", iso(end + after)]);
    } catch (error) {
      unread = error.message;
    }
  }
  // An image was used while the session ran when the session called it, it
  // was started or saved then, it logged or was started then, or it runs now
  // and was started or saved before the session ended.
  const [from, to] = [(start - before) * 1000, (end + after) * 1000];
  const within = (time) => {
    const at = time ? Date.parse(time) : NaN;
    return at >= from && at <= to;
  };
  const called = new Set(resources?.pharo?.images ?? []);
  const logsOf = new Map(logs.map((each) => [each.name, each]));
  const logged = (name) => (logsOf.get(name)?.debugLog.length ?? 0) > 0 || (logsOf.get(name)?.starts ?? []).some((each) => within(each.started));
  const used = images.filter((image) => {
    const last = image.lastUsed ? Date.parse(image.lastUsed) : NaN;
    return called.has(image.name) || within(image.lastUsed) || (image.running && !(last > to)) || logged(image.name);
  });
  sections.push({
    title: "Images",
    facts: [
      ["In the project", String(images.length)],
      ["Used while it ran", used.map((image) => image.name).join(", ") || "none"],
      ...(unread ? [["Logs not read", unread]] : []),
    ],
  });
  for (const image of used) {
    const own = logsOf.get(image.name);
    // A log too long to read whole is read from a time on, which may be
    // after the session began.
    const cut = own?.debugLogFrom && Date.parse(own.debugLogFrom) > from ? [["PharoDebug.log", `too long: read from ${minute(own.debugLogFrom)} on`]] : [];
    sections.push({ title: `Image ${image.name}`, facts: [...imageFacts(image), ...cut] });
    if (own?.debugLog.length) {
      const earlier = own.earlierEntries ? `\n\n[${own.earlierEntries} earlier entries left out]` : "";
      sections.push({
        title: `Image ${image.name}: PharoDebug.log`,
        text: own.debugLog.map((entry) => entry.text).join("\n\n") + earlier,
      });
    }
    // A start that printed nothing says nothing a log box would show.
    for (const startLog of (own?.starts ?? []).filter((each) => each.stdout || each.stderr)) {
      sections.push({
        title: `Image ${image.name}: the end of what the start at ${minute(startLog.started)} printed`,
        text: [startLog.stdout && `stdout:\n${startLog.stdout}`, startLog.stderr && `stderr:\n${startLog.stderr}`]
          .filter(Boolean)
          .join("\n\n"),
      });
    }
  }
  return answer;
}

/** @param {ImageInfo} image */
function imageFacts(image) {
  const mcp = mcpOf(image.mcp);
  return [
    ["State", image.state],
    ...(image.pharoVersion ? [["Pharo", image.pharoVersion]] : []),
    ...(image.template ? [["Template", image.template]] : []),
    ...(mcp ? [["MCP", mcp]] : []),
    ...(image.lastUsed ? [["Last used", minute(image.lastUsed)]] : []),
  ];
}

/**
 * The MCP an image runs, as its record says it: a release PLexus loaded, a
 * script's, or the one of the image it was copied from.
 * @param {ImageMcp | undefined} mcp
 */
function mcpOf(mcp) {
  switch (mcp?.source) {
    case undefined:
      return undefined;
    case "pin":
      return mcp.version;
    case "script":
      return "loaded by a script";
    case "image":
      return mcp.version ?? "kept from the image it was copied from";
    default:
      // A source this release does not know of fails the type check of the
      // PLexus that brings it, and is left out until then.
      return void (/** @satisfies {never} */ (mcp));
  }
}

/** @param {number} seconds */
const iso = (seconds) => new Date(seconds * 1000).toISOString();
const minute = (time) => {
  const date = new Date(time);
  return Number.isNaN(date.getTime()) ? String(time) : `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
};

function claudeConfigDir() {
  return process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
}

const marketplace = "pharo-agent@evref-bl";

/**
 * The plugin as Claude Code installed it: the install of the project the
 * session ran in, the nearest when projects nest, else the user's; from this
 * marketplace before another's plugin of the same name. Claude Code keeps no
 * history of it, so a plugin updated after the session started says the
 * later version.
 */
export function installedPlugin(claudeDir, cwd) {
  let records;
  try {
    records = JSON.parse(fs.readFileSync(path.join(claudeDir, "plugins", "installed_plugins.json"), "utf8")).plugins;
  } catch {
    return undefined;
  }
  const installs = Object.entries(records ?? {})
    .filter(([name]) => name.split("@")[0] === "pharo-agent")
    .sort(([a], [b]) => Number(b === marketplace) - Number(a === marketplace))
    .flatMap(([, list]) => (Array.isArray(list) ? list.filter((each) => each && typeof each === "object") : []));
  // A folder holds itself and what is under it, whatever ends its path and,
  // on Windows, whatever case it is written in.
  const key = (dir) => {
    const resolved = path.resolve(dir);
    return process.platform === "win32" ? resolved.toLowerCase() : resolved;
  };
  const inside = (dir) => {
    if (typeof dir !== "string" || dir === "" || !cwd) {
      return false;
    }
    const relative = path.relative(key(dir), key(cwd));
    return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
  };
  const projects = installs
    .filter((each) => each.scope !== "user" && inside(each.projectPath))
    .sort((a, b) => key(b.projectPath).length - key(a.projectPath).length);
  return projects[0] ?? installs.find((each) => each.scope === "user");
}

/** A version, which a command line takes as it is. */
const version = /^[0-9A-Za-z.+-]+$/;

/**
 * The PLexus an install runs: the one its server declaration names, or, in
 * a release that ran the PLexus it carried, that one.
 */
export function plexusPin(installPath) {
  try {
    const servers = JSON.parse(fs.readFileSync(path.join(installPath, ".mcp.json"), "utf8")).mcpServers;
    for (const server of Object.values(servers ?? {})) {
      for (const arg of server.args ?? []) {
        const pin = /^@evref-bl\/plexus@(.+)$/.exec(arg)?.[1];
        if (pin) {
          return version.test(pin) ? pin : undefined;
        }
      }
    }
  } catch {
    // No declaration to read.
  }
  try {
    const carried = JSON.parse(fs.readFileSync(path.join(installPath, "node_modules", "@evref-bl", "plexus", "package.json"), "utf8")).version;
    return version.test(carried) ? carried : undefined;
  } catch {
    return undefined;
  }
}

/**
 * What a command that answered nothing said of why: PLexus says what it
 * could not do first, then its usage; npm says it on the first error line
 * past its code, number, call and path; a crash says its error before Node's
 * version, which is its last line.
 */
export function whatFailed(stderr, status) {
  const said = `${stderr ?? ""}`.trim().split(/\r?\n/).filter(Boolean);
  const npm = said.filter((line) => /^npm (error|ERR!) /.test(line));
  return (
    said.find((line) => line.startsWith("plexus: ")) ??
    npm.find((line) => !/^npm (error|ERR!) +(code|errno|syscall|path|A complete log|\d+$)\b/.test(line)) ??
    npm[0] ??
    said.find((line) => /^\w*Error\b/.test(line)) ??
    said.at(-1) ??
    `exit status ${status}`
  );
}

/** The variable that gives PLexus the session's folder. */
const projectVariable = "PHARO_AGENT_REPORT_PROJECT";

/**
 * What a PLexus command answers for the project in `project`, run with the
 * given release through npx, from its cache when it has it.
 * @param {string} version
 * @param {string} project
 * @param {string[]} args
 * @returns {any[]}
 */
export function runPlexus(version, project, args) {
  // A scope set for PLexus would replace the session's folder. The folder
  // goes in a variable, and the command runs in the home folder: the
  // session's may be gone, or a share that a Windows shell cannot start in,
  // and its path may hold any character.
  const run = npx(["--yes", "--prefer-offline", `@evref-bl/plexus@${version}`, ...args, "--project-env", projectVariable], {
    omit: ["PLEXUS_SCOPE"],
    add: { [projectVariable]: project },
    cwd: os.homedir(),
    encoding: "utf8",
    timeout: 120_000,
    // The logs of a project's every image run past the default megabyte.
    maxBuffer: 64 * 1024 * 1024,
  });
  if (run.error) {
    throw new Error(run.error.message);
  }
  let answer;
  try {
    answer = JSON.parse(run.stdout);
  } catch {
    throw new Error(whatFailed(run.stderr, run.status));
  }
  if (!Array.isArray(answer)) {
    throw new Error(answer?.error ?? "PLexus answered no list");
  }
  return answer;
}
