import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { addServerEntry, ServerEntryRefusal, serverFile } from "./host-config.js";
import { hosts as mcpHosts } from "./hosts.js";
import { outsideProject } from "./npx.js";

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
  return {
    name: facts.name,
    skills: facts.skills.includes(skillsDirectory) ? skillsDirectory : facts.skills[0],
    servers: facts.servers,
    configs: facts.servers.files,
    project: facts.startsInProject === true,
    entry: (command) => facts.local(command),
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
  return ["npx", "--yes", ...outsideProject, `@evref-bl/plexus@${plexus}`, "mcp", ...(project ? ["--project", "."] : [])];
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

  const command = serverCommand(release.plexus, { project: target.project === true });
  const config = configFile(project, target);
  const configured = withServer(config, target, command);
  if (configured !== undefined) {
    checkWritable(config.path, config.relative);
  }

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

  if (configured !== undefined) {
    writeWhole(config.path, configured);
  }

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
 * link is written through, to the file it names, made with its folder if it
 * is not yet, and the file keeps its permissions. A file with other names is written in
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
  fs.mkdirSync(path.dirname(target), { recursive: true });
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

/**
 * The host's project server file, as MCP picks it among those the host reads,
 * with its text, undefined while it does not exist.
 */
function configFile(project, target) {
  const texts = new Map(target.configs.map((name) => [name, readConfig(path.join(project, name), name)]));
  const relative = serverFile(target.servers, (name) => texts.get(name), "pharo");
  return { relative, path: path.join(project, relative), text: texts.get(relative) };
}

/**
 * The text of a file the host reads its servers from, undefined while it does
 * not exist. One that cannot be read is refused: the host would not read it
 * either, and it may already list the server.
 */
function readConfig(file, shown) {
  try {
    return fs.readFileSync(file, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") {
      return undefined;
    }
    throw new Refusal(`${shown} cannot be read (${error.code ?? error.message}): make it a file you can read, then install again.`);
  }
}

/**
 * The server file's text with the `pharo` server running `command`, replacing
 * one an earlier install, or a person, wrote: undefined when it holds that
 * entry already. MCP's editor says what it keeps and what it refuses.
 */
function withServer(config, target, command) {
  try {
    return addServerEntry(config.text, {
      servers: target.servers,
      name: "pharo",
      entry: target.entry(command),
      file: config.relative,
      replace: true,
    });
  } catch (error) {
    if (error instanceof ServerEntryRefusal) {
      throw new Refusal(`${error.file} is left as it is: ${error.reason}. ${error.instruction}:\n\n${error.byHand.trimEnd()}`);
    }
    throw error;
  }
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
