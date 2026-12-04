#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { anyHost, hosts, install, Refusal, skillsDirectory, thisRelease } from "./install.js";

const usage = `Usage: pharo-agent install [--host <${Object.keys(hosts).join("|")}>]
       pharo-agent report [--session ID] [options]

install writes into the project in the current directory what a host without
the plugin needs: the skills and the pharo server entry. With no --host, the
skills go into ${skillsDirectory} and the entry into ${anyHost.configs[0]}, which
most hosts read; --host writes them where that host reads them. Run a later
release's to update them. Claude Code installs the plugin from its
marketplace instead.

report builds the page of one Claude Code session, with the versions of the
Pharo tools, the images the session used and what they logged. The page
stays on your machine; its Export view saves what you tick of it as the
report of a problem to share. pharo-agent report --help says more.`;

/** Exits 0 on success, 1 on a refusal and 2 on a command line it cannot read. */
async function main(argv) {
  if (argv[0] === "report") {
    const { runReport } = await import("./report.js");
    return runReport(argv.slice(1));
  }
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(usage);
    return 0;
  }
  if (argv.length === 1 && argv[0] === "--version") {
    console.log(thisRelease().version);
    return 0;
  }

  const [command, ...options] = argv;
  if (command !== "install") {
    return unreadable(command === undefined ? "Missing the command" : `Unknown command ${command}`);
  }
  let host;
  for (let index = 0; index < options.length; index++) {
    const [option, inline] = options[index].split(/=(.*)/s, 2);
    if (option !== "--host") {
      return unreadable(`Unknown option ${option}`);
    }
    host = inline ?? options[++index];
    if (host === undefined || host.trim() === "") {
      return unreadable("--host needs a value");
    }
  }
  const key = host?.trim().toLowerCase();
  if (key === "claude" || key === "claude-code") {
    console.error(
      "pharo-agent: Claude Code installs the plugin itself: /plugin install pharo-agent --marketplace Evref-BL/pharo-agent-plugin.",
    );
    return 1;
  }
  if (key !== undefined && !Object.hasOwn(hosts, key)) {
    return unreadable(`--host is one of ${Object.keys(hosts).join(", ")}, or left out for any other host`);
  }

  try {
    const done = install({ host: key, project: process.cwd() });
    const lines = [
      `Installed pharo-agent ${done.release.version} for ${done.host} in ${process.cwd()}:`,
      `  ${done.skillsDirectory}: ${done.skills.join(", ")}`,
      ...(done.removed.length > 0 ? [`  removed from ${done.skillsDirectory}: ${done.removed.join(", ")}`] : []),
      `  ${done.config}: the pharo server, running PLexus ${done.release.plexus}`,
      fetchPlexus(done.release.plexus),
      ...(key === undefined
        ? [
            `A host that does not read ${done.config} takes the pharo server in its own MCP settings, as a local command: ${done.command.join(" ")}`,
          ]
        : []),
      ...(done.notice ? [done.notice] : []),
      key === "codex"
        ? "Codex reads .codex/config.toml in a trusted project only. A new session loads both."
        : "A new session loads both.",
    ];
    console.log(lines.join("\n"));
    return 0;
  } catch (error) {
    if (error instanceof Refusal) {
      console.error(`pharo-agent: ${error.message}`);
      return 1;
    }
    throw error;
  }
}

/**
 * Fetches the server's PLexus into npx's cache now, as the host's first
 * session would. A session that ended during that fetch left the next one
 * without the server until its lock went stale.
 */
function fetchPlexus(version) {
  // An npx that ran this passes its own package down, which would replace
  // the one asked for here.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !/^npm_config_(package|call)$/i.test(name)),
  );
  const fetched = spawnSync("npx", ["--yes", `@evref-bl/plexus@${version}`, "--version"], {
    encoding: "utf8",
    env,
    timeout: 300_000,
    // npx is a .cmd file on Windows, which Node runs only through a shell.
    shell: process.platform === "win32",
  });
  return fetched.status === 0
    ? `  npx: PLexus ${version} fetched, so the first session starts at once`
    : `  npx: PLexus ${version} could not be fetched now; the first session fetches it`;
}

function unreadable(message) {
  console.error(`pharo-agent: ${message}\n\n${usage}`);
  return 2;
}

process.exitCode = await main(process.argv.slice(2));
