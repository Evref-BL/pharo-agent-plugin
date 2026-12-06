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
const recordFile = ".pharo-agent.json";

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
  writeWhole(recordPath, `${JSON.stringify({ release: release.version, skills }, null, 2)}\n`);

  fs.mkdirSync(path.dirname(config.path), { recursive: true });
  writeWhole(config.path, configured);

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

/**
 * Writes a file whole or not at all: into a file beside it, renamed over it
 * once written, so that a write that fails partway leaves it as it was. A
 * link is written through, to the file it names, made if it is not yet, and
 * the file keeps its permissions. A file with other names is written in
 * place: a new file would part it from them.
 */
function writeWhole(file, content) {
  const target = linkedFile(file);
  const before = fs.statSync(target, { throwIfNoEntry: false });
  if (before && before.nlink > 1) {
    fs.writeFileSync(target, content);
    return;
  }
  const temporary = `${target}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(temporary, content);
    if (before) {
      fs.chmodSync(temporary, before.mode & 0o7777);
    }
    fs.renameSync(temporary, target);
  } catch (error) {
    fs.rmSync(temporary, { force: true });
    throw error;
  }
}

/** The file a write to `file` changes: the one its links end at, which may not exist yet. */
function linkedFile(file) {
  try {
    return fs.realpathSync(file);
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw error;
    }
    const link = fs.lstatSync(file, { throwIfNoEntry: false });
    return link?.isSymbolicLink() ? linkedFile(path.resolve(path.dirname(file), fs.readlinkSync(file))) : file;
  }
}

/** Refuses, before anything is written, a file that exists and cannot be written. */
function checkWritable(file, shown) {
  if (!fs.existsSync(file)) {
    return;
  }
  try {
    fs.accessSync(file, fs.constants.W_OK);
  } catch {
    throw new Refusal(`${shown} cannot be written: make it writable, then install again.`);
  }
}

/** A file's text without its byte-order mark, with that mark and the line end it uses, to write it back with them. */
function textParts(text) {
  const bom = text.startsWith("\uFEFF") ? "\uFEFF" : "";
  return { bom, eol: text.match(/\r?\n/)?.[0] ?? "\n", body: text.slice(bom.length) };
}

/** The host's project configuration: the first that exists, else the first it reads. */
function configFile(project, target) {
  const relative = target.configs.find((name) => fs.existsSync(path.join(project, name))) ?? target.configs[0];
  const file = path.join(project, relative);
  checkWritable(file, relative);
  return { relative, path: file, text: fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "" };
}

function readRecord(file, shown) {
  if (!fs.existsSync(file)) {
    return { skills: [] };
  }
  checkWritable(file, shown);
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

// A table's header, or an array of tables' header: both end the table before them.
const tableHeader = /^\s*\[\[?\s*([^\[\]]+?)\s*\]\]?\s*(?:#.*)?$/;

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
  const { bom, eol, body } = textParts(text);
  const lines = body === "" ? [] : body.replace(/\r?\n$/, "").split(/\r?\n/);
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
  for (const statement of tomlStatements(lines)) {
    const [line] = statement;
    const header = line.match(tableHeader);
    if (header) {
      table = tableName(header[1]);
      main = !line.trimStart().startsWith("[[") && table === "mcp_servers.pharo" && !found;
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
      continue;
    }
    if (key !== undefined && Object.hasOwn(entry, key)) {
      defaultsSet.add(key);
    }
    // A `pharo` server written as dotted keys or an inline table is not one
    // this edits.
    const dotted = table === "" && /^\s*["']?mcp_servers["']?\s*(\.\s*["']?pharo["']?|=.*\bpharo\b)/.test(statement.join(" "));
    const inTable = table === "mcp_servers" && /^\s*["']?pharo["']?\s*[.=]/.test(line);
    if (dotted || inTable) {
      throw new Refusal(
        `${file} defines the pharo server in a form this does not edit. Replace it with this table, then install again:\n\n${codexTable(entry)}`,
      );
    }
    kept.push(...statement);
  }
  if (found) {
    kept.splice(defaultsAt, 0, ...defaults.filter((line) => !defaultsSet.has(line.split(" ")[0])));
  } else {
    kept.push(...(kept.length > 0 && kept.at(-1).trim() !== "" ? [""] : []), ...block);
  }
  while (kept.length > 0 && kept.at(-1).trim() === "") kept.pop();
  return `${bom}${kept.join(eol)}${eol}`;
}

/**
 * A TOML file's lines, grouped by what each says: a header; a key with its
 * value, on as many lines as a multi-line string or array takes; or a line
 * with neither. A line inside a value is never read as a header or a key.
 */
function tomlStatements(lines) {
  const statements = [];
  let open = { quotes: "", brackets: 0 };
  for (const line of lines) {
    if (open.quotes !== "" || open.brackets > 0) {
      statements.at(-1).push(line);
    } else {
      statements.push([line]);
      if (/^\s*\[/.test(line)) {
        continue;
      }
    }
    open = stillOpen(line, open);
  }
  return statements;
}

/**
 * What is open at the end of a TOML line that starts with `open`: the quotes
 * of a multi-line string, and how many brackets of arrays and inline tables.
 */
function stillOpen(line, { quotes, brackets }) {
  for (let at = 0; at < line.length; at++) {
    const char = line[at];
    if (quotes !== "") {
      if (quotes === '"""' && char === "\\") {
        at++;
      } else if (line.startsWith(quotes, at)) {
        // Up to two quotes before the closing three are the string's own.
        let run = 3;
        while (run < 5 && line[at + run] === char) run++;
        at += run - 1;
        quotes = "";
      }
    } else if (char === "#") {
      break;
    } else if (char === '"' || char === "'") {
      if (line.startsWith(char.repeat(3), at)) {
        quotes = char.repeat(3);
        at += 2;
      } else {
        // A one-line string, which ends on its line.
        at++;
        while (at < line.length && line[at] !== char) at += char === '"' && line[at] === "\\" ? 2 : 1;
      }
    } else if (char === "[" || char === "{") {
      brackets++;
    } else if (char === "]" || char === "}") {
      brackets--;
    }
  }
  return { quotes, brackets };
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
  const { bom, eol, body } = textParts(text);
  let config;
  try {
    config = body.trim() === "" ? { ...servers.base } : JSON.parse(body);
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
  // JSON writes a line end inside a string as \n, so each one it writes ends a line.
  return `${bom}${JSON.stringify(config, null, indentation(body)).replaceAll("\n", eol)}${eol}`;
}

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The indentation a JSON file already uses, two spaces otherwise. */
function indentation(text) {
  return text.match(/\n([ \t]+)"/)?.[1] ?? 2;
}
