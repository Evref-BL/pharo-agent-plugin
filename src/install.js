import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Where most hosts read a project's skills. */
export const skillsDirectory = ".agents/skills";

/**
 * A host whose project file lists its servers as a JSON object under `key`,
 * each entry built from the command by `entry`. `project` says the host
 * starts the server in the project.
 */
function jsonHost(name, configs, key, entry, { skills = skillsDirectory, project = false } = {}) {
  return { name, skills, configs, project, edit: (text, command, file) => jsonConfig(text, command, file, key, entry) };
}

/** The entry most hosts take: the command and its arguments. */
const commandAndArgs = (command) => ({ command: command[0], args: command.slice(1) });

/** The same, saying it is a local command, for the hosts whose documentation writes so. */
const stdio = (command) => ({ type: "stdio", ...commandAndArgs(command) });

/**
 * Hosts that read the skills and a server entry from the project, not from a
 * plugin, each where its documentation, or its source, says. A host that
 * starts the server in the project passes it as `.`; another gives it as MCP
 * roots, or is asked for it by the server at the first call.
 */
export const hosts = {
  codex: { name: "Codex", skills: skillsDirectory, configs: [".codex/config.toml"], edit: codexConfig, project: true },
  opencode: {
    name: "OpenCode",
    skills: skillsDirectory,
    configs: ["opencode.json", "opencode.jsonc"],
    edit: openCodeConfig,
    project: true,
  },
  copilot: jsonHost("Copilot", [".mcp.json"], "mcpServers", stdio, { skills: ".github/skills" }),
  cursor: jsonHost("Cursor", [".cursor/mcp.json"], "mcpServers", stdio),
  devin: jsonHost("Devin", [".devin/mcp_config.json"], "mcpServers", commandAndArgs),
  factory: jsonHost("Factory Droid", [".factory/mcp.json"], "mcpServers", stdio),
  gemini: jsonHost("Gemini CLI", [".gemini/settings.json"], "mcpServers", commandAndArgs),
  junie: jsonHost("Junie", [".junie/mcp/mcp.json"], "mcpServers", commandAndArgs, { project: true }),
  kiro: jsonHost("Kiro", [".kiro/settings/mcp.json"], "mcpServers", commandAndArgs, { skills: ".kiro/skills" }),
  qwen: jsonHost("Qwen Code", [".qwen/settings.json"], "mcpServers", commandAndArgs),
  amp: {
    ...jsonHost("Amp", [".amp/settings.json"], "amp.mcpServers", commandAndArgs),
    notice: "Amp starts a project's server once approved: run `amp mcp approve pharo`.",
  },
  zed: jsonHost("Zed", [".zed/settings.json"], "context_servers", commandAndArgs, { project: true }),
};

/** What an install naming no host writes: the conventions most hosts read. */
export const anyHost = jsonHost("any host", [".mcp.json"], "mcpServers", stdio);

/** The record of what an install wrote among the skills, read by the next one. */
export const recordFile = ".pharo-agent.json";

/** An install that would change something it should not, said before anything is written. */
export class Refusal extends Error {}

/** This release: its version, the PLexus it pins, and the skills it carries. */
export function thisRelease(root = packageRoot) {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  return {
    version: manifest.version,
    plexus: manifest.devDependencies["@evref-bl/plexus"],
    skills: path.join(root, "plugin", "skills"),
  };
}

/**
 * The command that serves the project's images, with the PLexus a release
 * pins: in the directory the host starts it in, for a host that starts it in
 * the project, else in the project the host gives.
 */
export function serverCommand(plexus, { project = true } = {}) {
  return ["npx", "--yes", `@evref-bl/plexus@${plexus}`, "mcp", ...(project ? ["--project", "."] : [])];
}

/**
 * Writes the release's skills and the `pharo` server entry into the project
 * for a host. Everything is read and checked first, so a refusal writes
 * nothing.
 */
export function install({ host, project, release = thisRelease() }) {
  const target = host === undefined ? anyHost : hosts[host];
  if (target === undefined) {
    throw new Refusal(`Unknown host ${host}.`);
  }

  const config = configFile(project, target);
  const command = serverCommand(release.plexus, { project: target.project === true });
  const configured = target.edit(config.text, command, config.relative);

  const skillsRoot = path.join(project, target.skills);
  const recordPath = path.join(skillsRoot, recordFile);
  const before = readRecord(recordPath, path.join(target.skills, recordFile));
  const skills = fs
    .readdirSync(release.skills, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(release.skills, entry.name, "SKILL.md")))
    .map((entry) => entry.name)
    .sort();
  const removed = before.skills.filter((name) => !skills.includes(name) && isSkillName(name));

  for (const name of removed) {
    fs.rmSync(path.join(skillsRoot, name), { recursive: true, force: true });
  }
  for (const name of skills) {
    const destination = path.join(skillsRoot, name);
    fs.rmSync(destination, { recursive: true, force: true });
    fs.cpSync(path.join(release.skills, name), destination, { recursive: true });
  }
  fs.writeFileSync(recordPath, `${JSON.stringify({ release: release.version, skills }, null, 2)}\n`);

  fs.mkdirSync(path.dirname(config.path), { recursive: true });
  fs.writeFileSync(config.path, configured);

  return {
    host: target.name,
    release,
    skills,
    removed,
    skillsDirectory: target.skills,
    config: config.relative,
    command,
    ...(target.notice ? { notice: target.notice } : {}),
  };
}

/** The host's project configuration: the first that exists, else the first it reads. */
function configFile(project, target) {
  const relative = target.configs.find((name) => fs.existsSync(path.join(project, name))) ?? target.configs[0];
  const file = path.join(project, relative);
  return { relative, path: file, text: fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "" };
}

function readRecord(file, shown) {
  if (!fs.existsSync(file)) {
    return { skills: [] };
  }
  try {
    const record = JSON.parse(fs.readFileSync(file, "utf8"));
    if (Array.isArray(record.skills) && record.skills.every((name) => typeof name === "string")) {
      return record;
    }
  } catch {
    // Said below, as for a record of the wrong shape.
  }
  throw new Refusal(
    `${shown} does not say which skills an earlier install wrote: delete it, and any of those skills, then install again.`,
  );
}

/** A skill directory's name, never a path, so a record cannot remove anything else. */
function isSkillName(name) {
  return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name);
}

const tableHeader = /^\s*\[\s*([^\[\]]+?)\s*\]\s*(?:#.*)?$/;

/** A TOML table name with its quotes and the spaces around its dots dropped. */
function tableName(header) {
  return header.replace(/\s*\.\s*/g, ".").replace(/["']/g, "");
}

/**
 * How long Codex waits for the server, where its defaults are 10 s to start it
 * and 60 s for a call: a first start downloads PLexus, and a call lasts as long
 * as the tests it runs or the code it loads, which Claude Code waits 30 minutes
 * for.
 */
const codexWaits = { startup_timeout_sec: 60, tool_timeout_sec: 1800 };

/**
 * Codex's configuration with the `[mcp_servers.pharo]` table, and its own
 * subtables, replaced by one running `command`, in place, or appended.
 */
export function codexConfig(text, command, file = ".codex/config.toml") {
  const lines = text === "" ? [] : text.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n");
  const block = codexTable(command).split("\n");
  const runs = codexCommand(command);

  // The table's command and args give way to the release's, written under its
  // header; its other keys and its subtables, such as env, stay, and so do the
  // waits it sets: the others are written after the command.
  const kept = [];
  const waitsSet = new Set();
  let waitsAt = -1;
  let table = "";
  let main = false;
  let found = false;
  let inArray = false;
  for (const line of lines) {
    if (inArray) {
      inArray = !/\]\s*(?:#.*)?$/.test(line);
      continue;
    }
    const header = line.match(tableHeader);
    if (header && !line.trimStart().startsWith("[[")) {
      table = tableName(header[1]);
      main = table === "mcp_servers.pharo" && !found;
      kept.push(line);
      if (main) {
        kept.push(...runs);
        waitsAt = kept.length;
        found = true;
      }
      continue;
    }
    if (main && /^\s*["']?(?:command|args)["']?\s*=/.test(line)) {
      inArray = /^\s*["']?args["']?\s*=\s*\[/.test(line) && !/\]\s*(?:#.*)?$/.test(line);
      continue;
    }
    const key = main ? line.match(/^\s*["']?([\w-]+)["']?\s*=/)?.[1] : undefined;
    if (key !== undefined && Object.hasOwn(codexWaits, key)) {
      waitsSet.add(key);
    }
    // A `pharo` server written as dotted keys or an inline table is not one
    // this edits.
    const dotted = table === "" && /^\s*["']?mcp_servers["']?\s*(\.\s*["']?pharo["']?|=.*\bpharo\b)/.test(line);
    const inTable = table === "mcp_servers" && /^\s*["']?pharo["']?\s*[.=]/.test(line);
    if (dotted || inTable) {
      throw new Refusal(
        `${file} defines the pharo server in a form this does not edit. Replace it with this table, then install again:\n\n${codexTable(command)}`,
      );
    }
    kept.push(line);
  }
  if (found) {
    kept.splice(waitsAt, 0, ...waitLines().filter((line) => !waitsSet.has(line.split(" ")[0])));
  } else {
    kept.push(...(kept.length > 0 && kept.at(-1).trim() !== "" ? [""] : []), ...block);
  }
  while (kept.length > 0 && kept.at(-1).trim() === "") kept.pop();
  return `${kept.join("\n")}\n`;
}

function codexTable(command) {
  return ["[mcp_servers.pharo]", ...codexCommand(command), ...waitLines()].join("\n");
}

function codexCommand(command) {
  const args = command.slice(1).map((arg) => JSON.stringify(arg));
  return [`command = ${JSON.stringify(command[0])}`, `args = [${args.join(", ")}]`];
}

function waitLines() {
  return Object.entries(codexWaits).map(([key, seconds]) => `${key} = ${seconds}`);
}

/**
 * OpenCode's configuration with its `pharo` server running `command`, under
 * `mcp.servers`, or directly under `mcp` where the file already lists its
 * servers that older way. Every other key is kept, the entry's own included.
 */
export function openCodeConfig(text, command, file = "opencode.json") {
  const byHand = (why) =>
    new Refusal(
      `${file} ${why}. Add the pharo server to its "mcp" "servers" yourself:\n\n"pharo": ${JSON.stringify(openCodeEntry(undefined, command))}`,
    );
  let config;
  try {
    config = text.trim() === "" ? { $schema: "https://opencode.ai/config.json" } : JSON.parse(text);
  } catch {
    throw byHand("is not plain JSON, which this edits");
  }
  if (!isObject(config) || (config.mcp !== undefined && !isObject(config.mcp))) {
    throw byHand("does not hold a configuration this edits");
  }

  const mcp = config.mcp ?? {};
  const older = mcp.servers === undefined && Object.keys(mcp).some((key) => key !== "pharo");
  if (older) {
    mcp.pharo = { ...openCodeEntry(mcp.pharo, command), enabled: true };
  } else {
    if (mcp.servers !== undefined && !isObject(mcp.servers)) {
      throw byHand("has an mcp.servers this does not edit");
    }
    const entry = openCodeEntry(mcp.servers?.pharo ?? mcp.pharo, command);
    delete mcp.pharo;
    mcp.servers = { ...mcp.servers, pharo: entry };
  }
  config.mcp = mcp;
  return `${JSON.stringify(config, null, indentation(text))}\n`;
}

/** The pharo entry running `command`, with what an earlier one set besides. */
function openCodeEntry(earlier, command) {
  const { type, command: _command, enabled, ...rest } = isObject(earlier) ? earlier : {};
  return { type: "local", command, ...rest };
}

/** The keys that say how an entry reaches its server, which the release's entry replaces. */
const transportKeys = ["type", "command", "args", "url", "httpUrl", "serverUrl", "uri", "transport"];

/**
 * A host's JSON configuration with its `pharo` server, under `key`, running
 * `command` as `entry` builds it. Every other key is kept, the entry's own
 * included, such as its env.
 */
export function jsonConfig(text, command, file, key, entry) {
  const byHand = (why) =>
    new Refusal(
      `${file} ${why}. Add the pharo server to its "${key}" yourself:\n\n"pharo": ${JSON.stringify(entry(command))}`,
    );
  let config;
  try {
    config = text.trim() === "" ? {} : JSON.parse(text);
  } catch {
    throw byHand("is not plain JSON, which this edits");
  }
  if (!isObject(config) || (config[key] !== undefined && !isObject(config[key]))) {
    throw byHand("does not hold a configuration this edits");
  }
  const earlier = isObject(config[key]?.pharo) ? config[key].pharo : {};
  const kept = Object.fromEntries(Object.entries(earlier).filter(([name]) => !transportKeys.includes(name)));
  config[key] = { ...config[key], pharo: { ...entry(command), ...kept } };
  return `${JSON.stringify(config, null, indentation(text))}\n`;
}

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The indentation a JSON file already uses, two spaces otherwise. */
function indentation(text) {
  return text.match(/\n([ \t]+)"/)?.[1] ?? 2;
}
