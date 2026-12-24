---
name: pharo-tools-missing
description: Find out why the Pharo tools are missing from this session, and reach the images without them. Use when the pharo MCP server failed to connect, was skipped for a recent failure, or lists no tools.
---

# The Pharo tools are missing

The plugin's `pharo` server is PLexus, which `npx` runs. When it does not
start, the host says only that the connection closed. Do not write a bridge or
a client of your own: the commands below find the cause and reach the images.

## Find out why

Run what the server runs, in the project's folder:

```sh
npx --yes "--prefix=~//" --location=global --global=false @evref-bl/plexus@1.16.0 --version
```

It prints a version when PLexus starts. The failure has passed, or comes from
the environment the host runs in:

- Claude Code skips a server that failed for 15 minutes, in every session:
  "recent failure cached". The user can connect it again at once, with
  **Reconnect** in `/mcp`.
- The host may run with another `PATH` than your shell. It needs `node`,
  `npm` and `npx` there, of Node 22.15 or later.

Otherwise its last lines say why:

- `npx` or `node` is not found: Node is not installed, or not on the `PATH`.
- `ENOTFOUND`, `ECONNREFUSED`, `ETIMEDOUT`: npm does not reach its registry,
  which it needs at the first start of a release.
- `E401`, `E403`, `E404`, `ETARGET`: the registry in the user's npm settings
  does not serve this release. `npx` reads `~/.npmrc` and the `npm_config_*`
  variables, not the project's `.npmrc`.
- An error in PLexus's own code: it runs on a Node older than 22.15. When the
  project has `node_modules/.bin/node`, it runs on that one: run the commands
  from the home folder, and name the project by its path after `--project`.

Tell the user what you found and what would fix it. Change nothing in their
npm settings or their Node unasked.

## Go on meanwhile

Once that command prints a version, PLexus's commands do what the tools do.
`--project .` names the project, so they reach the images the tools list:

```sh
npx --yes "--prefix=~//" --location=global --global=false @evref-bl/plexus@1.16.0 image list --project .
npx --yes "--prefix=~//" --location=global --global=false @evref-bl/plexus@1.16.0 image start <image> --project .
npx --yes "--prefix=~//" --location=global --global=false @evref-bl/plexus@1.16.0 image call <image> evaluate '{"code": "6 * 7"}' --project .
npx --yes "--prefix=~//" --location=global --global=false @evref-bl/plexus@1.16.0 image stop <image> --project .
```

`image --help` lists the others. A stop does not save, unless `--save` says
so. An image that runs and that you did not start may be another session's:
leave it alone.

Go back to the tools once the server is connected.
