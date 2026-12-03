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
 * from `start` to `end`, in seconds since the epoch: the versions, the
 * project's images the session used, and what they logged then.
 */
export function evidence(
  { cwd, start, end },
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
  if (!cwd || !fs.existsSync(cwd)) {
    sections.push({ title: "Images", facts: [["Not read", "the session's folder is gone"]] });
    return answer;
  }

  // The images as the PLexus the session ran lists them, which npx has
  // cached; their logs from this release's, which reads them.
  let images;
  try {
    images = plexus(pinned ?? release.plexus, cwd, ["image", "list"]);
  } catch (error) {
    sections.push({ title: "Images", facts: [["PLexus did not list them", error.message]] });
    return answer;
  }
  let logs = [];
  let unread;
  try {
    logs = plexus(release.plexus, cwd, ["image", "logs", "--from", iso(start - before), "--to", iso(end + after)]);
  } catch (error) {
    unread = error.message;
  }
  const logsOf = new Map(logs.map((each) => [each.name, each]));
  const logged = (name) => (logsOf.get(name)?.debugLog.length ?? 0) + (logsOf.get(name)?.starts.length ?? 0) > 0;
  // An image ran while the session did when it was started or saved then,
  // logged then, or runs now and was started or saved before the session
  // ended.
  const [from, to] = [(start - before) * 1000, (end + after) * 1000];
  const used = images.filter((image) => {
    const last = image.lastUsed ? Date.parse(image.lastUsed) : NaN;
    return (last >= from && last <= to) || (image.running && !(last > to)) || logged(image.name);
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
    sections.push({ title: `Image ${image.name}`, facts: imageFacts(image) });
    const own = logsOf.get(image.name);
    if (own?.debugLog.length) {
      const earlier = own.earlierEntries ? `\n\n[${own.earlierEntries} earlier entries left out]` : "";
      sections.push({
        title: `Image ${image.name}: PharoDebug.log`,
        text: own.debugLog.map((entry) => entry.text).join("\n\n") + earlier,
      });
    }
    for (const startLog of own?.starts ?? []) {
      sections.push({
        title: `Image ${image.name}: the start at ${minute(startLog.started)}`,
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

/**
 * The plugin as Claude Code installed it: the install of the project the
 * session ran in, else the user's. Claude Code keeps no history of it, so a
 * plugin updated after the session started says the later version.
 */
export function installedPlugin(claudeDir, cwd) {
  let records;
  try {
    records = JSON.parse(fs.readFileSync(path.join(claudeDir, "plugins", "installed_plugins.json"), "utf8")).plugins;
  } catch {
    return undefined;
  }
  const installs = Object.entries(records ?? {})
    .filter(([key]) => key.split("@")[0] === "pharo-agent")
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
  return (
    installs.find((each) => each.scope !== "user" && inside(each.projectPath)) ??
    installs.find((each) => each.scope === "user")
  );
}

/** The PLexus an install runs: the one its server declaration names. */
export function plexusPin(installPath) {
  try {
    const servers = JSON.parse(fs.readFileSync(path.join(installPath, ".mcp.json"), "utf8")).mcpServers;
    for (const server of Object.values(servers ?? {})) {
      for (const arg of server.args ?? []) {
        const pin = /^@evref-bl\/plexus@(.+)$/.exec(arg)?.[1];
        if (pin) {
          return pin;
        }
      }
    }
  } catch {
    // No declaration to read.
  }
  return undefined;
}

/**
 * What a command that answered nothing said of why: PLexus says what it
 * could not do first, then its usage; npm says it on its first error line;
 * a crash says its error before Node's version, which is its last line.
 */
export function whatFailed(stderr, status) {
  const said = `${stderr ?? ""}`.trim().split(/\r?\n/).filter(Boolean);
  return (
    said.find((line) => line.startsWith("plexus: ")) ??
    said.find((line) => /^npm (error|ERR!) /.test(line)) ??
    said.find((line) => /^\w*Error\b/.test(line)) ??
    said.at(-1) ??
    `exit status ${status}`
  );
}

/**
 * What a PLexus command answers for the project in `cwd`, run with the
 * release this one pins through npx, from its cache when it has it.
 */
export function runPlexus(version, cwd, args) {
  // An npx that ran this passes its own package down, which would replace
  // the one asked for here.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !/^npm_config_(package|call)$/i.test(name)),
  );
  const command = ["npx", "--yes", "--prefer-offline", `@evref-bl/plexus@${version}`, ...args, "--project", "."];
  const options = { cwd, encoding: "utf8", env, timeout: 120_000, windowsHide: true };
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
