import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hosts as mcpHosts, serversPlace, valueAt } from "./hosts.js";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Where most hosts read a project's skills, and where an install writes them when the host reads them there. */
export const skillsDirectory = ".agents/skills";

/**
 * What an install writes for a host, from what MCP's hosts module says of
 * it: the skills, in `.agents/skills` if it reads them there, and its entry
 * for a server it starts, in its server file. A host that starts the server
 * in the project passes it as `.`; another gives it as MCP roots, or is asked
 * for it by the server at the first call.
 */
function target(facts) {
  const { servers } = facts;
  const edit = servers.format === "toml"
    ? (text, command, file) => codexConfig(text, command, file)
    : (text, command, file) => jsonConfig(text, facts.local(command), file, servers);
  return {
    name: facts.name,
    skills: facts.skills.includes(skillsDirectory) ? skillsDirectory : facts.skills[0],
    configs: servers.files,
    project: facts.startsInProject === true,
    edit,
    ...(facts.notice ? { notice: facts.notice } : {}),
  };
}

/**
 * The hosts an install takes by name: every host but Claude Code, which takes
 * the plugin.
 */
export const hosts = Object.fromEntries(
  Object.entries(mcpHosts)
    .filter(([name]) => name !== "agents" && name !== "claude")
    .map(([name, facts]) => [name, target(facts)]),
);

/** What an install naming no host writes: the conventions most hosts read. */
export const anyHost = target(mcpHosts.agents);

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
 * Codex's configuration with the `[mcp_servers.pharo]` table, and its own
 * subtables, replaced by one running `command`, in place, or appended. Its
 * entry's keys that say how to reach the server replace the table's; its
 * others, such as how long Codex waits, are written where the table sets none.
 */
export function codexConfig(text, command, file = ".codex/config.toml") {
  const entry = mcpHosts.codex.local(command);
  const lines = text === "" ? [] : text.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n");
  const block = codexTable(entry).split("\n");
  const runs = tomlLines(entry, (key) => transportKeys.includes(key));
  const defaults = tomlLines(entry, (key) => !transportKeys.includes(key));

  // The table's transport gives way to the release's, written under its
  // header; its other keys and its subtables, such as env, stay, and so do the
  // defaults it sets: the others are written after the transport.
  const kept = [];
  const defaultsSet = new Set();
  let defaultsAt = -1;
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
        defaultsAt = kept.length;
        found = true;
      }
      continue;
    }
    const key = main ? line.match(/^\s*["']?([\w-]+)["']?\s*=/)?.[1] : undefined;
    if (key !== undefined && transportKeys.includes(key)) {
      inArray = /=\s*\[/.test(line) && !/\]\s*(?:#.*)?$/.test(line);
      continue;
    }
    if (key !== undefined && Object.hasOwn(entry, key)) {
      defaultsSet.add(key);
    }
    // A `pharo` server written as dotted keys or an inline table is not one
    // this edits.
    const dotted = table === "" && /^\s*["']?mcp_servers["']?\s*(\.\s*["']?pharo["']?|=.*\bpharo\b)/.test(line);
    const inTable = table === "mcp_servers" && /^\s*["']?pharo["']?\s*[.=]/.test(line);
    if (dotted || inTable) {
      throw new Refusal(
        `${file} defines the pharo server in a form this does not edit. Replace it with this table, then install again:\n\n${codexTable(entry)}`,
      );
    }
    kept.push(line);
  }
  if (found) {
    kept.splice(defaultsAt, 0, ...defaults.filter((line) => !defaultsSet.has(line.split(" ")[0])));
  } else {
    kept.push(...(kept.length > 0 && kept.at(-1).trim() !== "" ? [""] : []), ...block);
  }
  while (kept.length > 0 && kept.at(-1).trim() === "") kept.pop();
  return `${kept.join("\n")}\n`;
}

function codexTable(entry) {
  return ["[mcp_servers.pharo]", ...tomlLines(entry, () => true)].join("\n");
}

/** The entry's keys that `chosen` takes, one TOML line each. */
function tomlLines(entry, chosen) {
  const value = (item) => (Array.isArray(item) ? `[${item.map((part) => JSON.stringify(part)).join(", ")}]` : JSON.stringify(item));
  return Object.entries(entry)
    .filter(([key]) => chosen(key))
    .map(([key, item]) => `${key} = ${value(item)}`);
}

/** OpenCode's configuration with its `pharo` server running `command`; see `jsonConfig`. */
export function openCodeConfig(text, command, file = "opencode.json") {
  return jsonConfig(text, mcpHosts.opencode.local(command), file, mcpHosts.opencode.servers);
}

/** The keys that say how an entry reaches its server, which the release's entry replaces. */
const transportKeys = ["type", "command", "args", "url", "httpUrl", "serverUrl", "uri", "transport"];

/** `config` with `value` at the path of `keys`, every other key kept in its place. */
function withValueAt(config, [key, ...rest], value) {
  const inner = rest.length === 0 ? value : withValueAt(isObject(config[key]) ? config[key] : {}, rest, value);
  return { ...config, [key]: inner };
}

/**
 * A host's JSON configuration with its `pharo` server as `entry`, where
 * `servers` says the file keeps them. Every other key is kept, the entry's
 * own included, such as its env. An entry at the older place a host still
 * reads moves to the current one, unless the file lists its servers there.
 */
export function jsonConfig(text, entry, file, servers) {
  const byHand = (why, place = { path: servers.path, keys: {} }) =>
    new Refusal(
      `${file} ${why}. Add the pharo server to its ${place.path.map((key) => `"${key}"`).join(" ")} yourself:\n\n"pharo": ${JSON.stringify({ ...entry, ...place.keys })}`,
    );
  let config;
  try {
    config = text.trim() === "" ? { ...servers.base } : JSON.parse(text);
  } catch {
    throw byHand("is not plain JSON, which this edits");
  }
  if (!isObject(config)) {
    throw byHand("does not hold a configuration this edits");
  }
  const place = serversPlace(servers, config, "pharo");
  const blocked = place.path.some((_, index) => {
    const value = valueAt(config, place.path.slice(0, index + 1));
    return value !== undefined && !isObject(value);
  });
  if (blocked) {
    throw byHand("does not hold a configuration this edits", place);
  }

  let earlier = valueAt(config, place.path)?.pharo;
  let dropped = [];
  const older = servers.older && place.path !== servers.older.path ? valueAt(config, servers.older.path) : undefined;
  if (isObject(older) && "pharo" in older) {
    earlier ??= older.pharo;
    dropped = Object.keys(servers.older.keys);
    delete older.pharo;
  }
  const kept = Object.fromEntries(
    Object.entries(isObject(earlier) ? earlier : {}).filter(([name]) => !transportKeys.includes(name) && !dropped.includes(name)),
  );
  const listed = valueAt(config, place.path) ?? {};
  config = withValueAt(config, place.path, { ...listed, pharo: { ...entry, ...kept, ...place.keys } });
  return `${JSON.stringify(config, null, indentation(text))}\n`;
}

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The indentation a JSON file already uses, two spaces otherwise. */
function indentation(text) {
  return text.match(/\n([ \t]+)"/)?.[1] ?? 2;
}
