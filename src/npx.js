// @ts-check
import { spawnSync } from "node:child_process";

/**
 * What keeps the project npx runs in out of what it runs. npx takes the
 * folder it finds a package.json or node_modules in for its own: the npm
 * settings, the workspaces and the packages there decide what starts, or stop
 * it. With a prefix, that folder is the prefix instead, and the command still
 * runs in the project. npm refuses a prefix that does not exist, so it is the
 * root of the drive the home folder is on: npm reads what follows `~/` as a
 * path from the home folder, and `/` leads to that root. A plain `/` would be
 * the project itself on Windows, when a drive letter stands for the project.
 * It is one word with its option: a host may read a word that starts with `~/`
 * as a path in the home folder before npm does, as VS Code does.
 * A location of `global` has npm leave out the .npmrc and the devEngines at
 * that root too, and `--global=false`, which must come after it, has npx still
 * install into its own cache. npx would take the package for the value of a
 * `--no-global`.
 */
export const outsideProject = ["--prefix=~//", "--location=global", "--global=false"];

/** `command` as a line for a shell, some of which would read `~//` as the home folder. */
export function commandLine(command) {
  return command.map((word) => (word.includes("~") ? `"${word}"` : word)).join(" ");
}

/** A word a command line takes as it is, with no space, quote or shell character in it. */
const word = /^[\w@./:+=~-]+$/;

/**
 * What `npx` answers for `args`, run as spawnSync runs it with `options`.
 * An npx that ran this passes its own package down, which would replace the
 * one asked for here, so the command goes without it, and without the
 * variables `omit` names; `add` sets others. npx is a .cmd file on Windows,
 * which Node runs only through a shell, and a shell takes one command line:
 * the arguments are joined into it, so each is a plain word.
 * @param {string[]} args
 * @param {Omit<import("node:child_process").SpawnSyncOptionsWithStringEncoding, "env" | "shell"> & { omit?: string[], add?: Record<string, string> }} options
 */
export function npx(args, { omit = [], add = {}, ...options }) {
  const odd = args.find((arg) => !word.test(arg));
  if (odd !== undefined) {
    throw new Error(`npx is given ${JSON.stringify(odd)}, which a command line would not take as it is`);
  }
  const left = new Set(["npm_config_package", "npm_config_call", ...omit].map((name) => name.toLowerCase()));
  const env = {
    ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !left.has(name.toLowerCase()))),
    ...add,
  };
  const spawn = { windowsHide: true, ...options, env };
  return process.platform === "win32"
    ? spawnSync(["npx", ...args].join(" "), { ...spawn, shell: true })
    : spawnSync("npx", args, spawn);
}
