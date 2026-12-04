// pharo-agent report: the timeline's report of a session, with what the
// Pharo tools say of the machine as its evidence: this plugin's install, the
// PLexus it runs, and what PLexus knows of the session's images and logs.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { report } from "@evref-bl/coding-agent-timeline";
import { thisRelease } from "./install.js";

export const command = "pharo-agent report";

/** Reads a session's logs from a minute before it to five after it: an error that stopped it is logged as it ends. */
const before = 60;
const after = 300;

/** Runs the report command; answers its exit status. */
export function runReport(argv) {
  return report(argv, { command, plugins: ["pharo"], evidence: (range) => evidence(range) });
}

/**
 * What the Pharo tools say of the machine for a session that ran in `cwd`
 * from `start` to `end`, in seconds since the epoch, calling the images in
 * `resources.pharo.images`: the versions, the project's images the session
 * used, and what they logged then.
 */
export function evidence(
  { cwd, start, end, resources },
  { release = thisRelease(), claudeDir = claudeConfigDir(), plexus = runPlexus } = {},
) {
  const installed = installedPlugin(claudeDir, cwd);
  const pinned = installed ? plexusPin(installed.installPath) : undefined;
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
  const logged = (name) => logsOf.get(name)?.debugLog.length > 0 || (logsOf.get(name)?.starts ?? []).some((each) => within(each.started));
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

function imageFacts(image) {
  const mcp = image.mcp?.source === "pin" ? image.mcp.version : image.mcp?.source === "script" ? "loaded by a script" : undefined;
  return [
    ["State", image.state],
    ...(image.pharoVersion ? [["Pharo", image.pharoVersion]] : []),
    ...(image.template ? [["Template", image.template]] : []),
    ...(mcp ? [["MCP", mcp]] : []),
    ...(image.lastUsed ? [["Last used", minute(image.lastUsed)]] : []),
  ];
}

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
    .sort(([a], [b]) => (b === marketplace) - (a === marketplace))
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
 */
export function runPlexus(version, project, args) {
  // An npx that ran this passes its own package down, which would replace
  // the one asked for here, and a scope set for PLexus would replace the
  // session's folder. The folder goes in a variable, and the command runs in
  // the home folder: the session's may be gone, or a share that a Windows
  // shell cannot start in, and its path may hold any character.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !/^(npm_config_(package|call)|PLEXUS_SCOPE)$/i.test(name)),
  );
  env[projectVariable] = project;
  const command = ["npx", "--yes", "--prefer-offline", `@evref-bl/plexus@${version}`, ...args, "--project-env", projectVariable];
  // The logs of a project's every image run past the default megabyte.
  const options = { cwd: os.homedir(), encoding: "utf8", env, timeout: 120_000, maxBuffer: 64 * 1024 * 1024, windowsHide: true };
  // npx is a .cmd file on Windows, which Node runs only through a shell, and
  // a shell takes one command line; these arguments hold no space or quote.
  const run =
    process.platform === "win32"
      ? spawnSync(command.join(" "), { ...options, shell: true })
      : spawnSync(command[0], command.slice(1), options);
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
