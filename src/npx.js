// @ts-check
import { spawnSync } from "node:child_process";

/**
 * What keeps the project npx runs in out of what it runs. npx takes the
 * folder it finds a package.json or node_modules in for its own: the npm
 * settings, the workspaces and the packages there decide what starts, or stop
 * it. With a prefix, that folder is the prefix instead, and the command still
 * runs in the project. npm refuses a prefix that does not exist, and hosts
 * expand no variable they all know, so it is the folder that holds the home
 * folder, which npm itself finds from `~/`.
 */
export const outsideProject = ["--prefix", "~/.."];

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
