# pharo-agent contributor guide

The plugin is the `plugin/` folder: manifests, a server declaration and
skills. `plugin/.mcp.json` runs the PLexus release the plugin pins with
`npx`, in the project Claude Code names; `plugin/mcp.json` runs it for the
hosts that read Agent Plugins, in the project VS Code's Copilot names in
`COPILOT_SESSION_CWD`; the other hosts name none, so the server learns the
project from their MCP roots, or from the agent, as in Codex.
`plugin/mcp_config.json` runs it for Antigravity, which reads that file for
the manifest in `plugin/.antigravity-plugin`. The rest of the repository
builds, tests and publishes it, with its code, run from npm with `npx`: the
installer, `pharo-agent install`, which writes the skills and
the server entry into a project for the hosts that cannot take the plugin,
and for Codex projects with calls longer than 5 minutes, when Codex stops a
plugin's call; and `pharo-agent report`, coding-agent-timeline's report of a
session with what the Pharo tools say of the machine as its evidence.

## Boundaries

- PLexus owns images and the server: the image tools, passing calls to an
  image, the server's instructions to the host, and its telemetry.
- MCP owns the tools inside an image, the Pharo guidance and what each agent
  host reads. The `pharo-*` skills here, apart from `pharo-feedback` and
  `pharo-tools-missing`, are copies built from the pinned
  `@evref-bl/pharo-mcp` by `npm run skills`, and `src/hosts.js` and
  `src/host-config.js` are its hosts module and the editor that adds a server
  to a host's file, copied by `npm run hosts`. Fix them in MCP; never edit a
  copy.
- coding-agent-timeline owns the report: reading the session, blanking it,
  and its page. It names no tool; `src/report.js` gives it the evidence.
- This repository owns the manifests, the marketplaces, the server
  declaration, the `pharo-feedback` and `pharo-tools-missing` skills, the
  report's evidence and the release.

## Rules

- `plugin/` holds only what a host reads. The plugin directory scans that
  folder alone, and a host installs nothing into it: no `package.json`, no
  dependencies.
- Pin dependencies to exact released versions: a release names the PLexus,
  MCP and coding-agent-timeline it was tested with. The timeline is the one
  dependency the commands load, for `report`. `npx` resolves PLexus's own dependencies within
  its ranges when a user first starts a release. `package.json` is the one
  place the PLexus pin is written; `npm run pin-plexus` moves it into
  `plugin/.mcp.json`, `plugin/mcp.json`, `plugin/mcp_config.json`, the
  `pharo-tools-missing` skill and the plugin's page.
- Every `npx` that is declared, documented or run here takes the options
  of `outsideProject` in `src/npx.js`, with `"--prefix=~//"` in quotes where a
  shell reads it, and never as two words: VS Code expands a word that starts
  with `~/`. Without them, `npx` takes the project it runs in for its own: the
  project's `.npmrc`, `package.json`, workspaces and `node_modules` stop the
  start or change what runs, and Claude Code then skips the server in every
  session for 15 minutes. The folder must exist, whatever the host and the
  system, and hold no project: npm reads `~//` as the root of the home folder's
  drive. It costs the machine's own npm settings, as the plugin's page says.
- `src/start.cjs`, the command npm runs, must load on any Node a project may
  install: `npx` runs it on that one, and it moves to npm's own. The commands
  are in `src/cli.js`.
- The `@evref-bl/pharo-mcp` pin is the MCP release PLexus loads into the
  images it creates. `update-plexus.yml` moves both pins, rebuilds the
  skills, copies the hosts and runs `pin-plexus`. `update-timeline.yml` moves
  the timeline's pin to its latest release.
- `scripts/set-version.mjs` moves every reference to the release: the
  manifests.
- The marketplaces install from `stable`, which the release workflow moves to
  a release once its tag exists.
- A release is major when what the Versions section of `plugin/README.md`
  lists changes, a tool's name or arguments included.
- Nothing is written into a user's project but by the installer, which
  writes only what the host reads: the skills, its record of them, and the
  server entry, keeping every other key and skill. It writes each file whole,
  with the byte-order mark and line ends it had. `report` writes its page in
  the home folder's `pharo-agent-reports`, or where `--out` says.

## Validation

- `npm test`. It never starts a Pharo image: the server test starts the
  declared server with `npx`, on a store of its own, where no image runs. The
  first run needs npm's registry, from which `npx` fetches PLexus.
- `npm run check` type-checks the report and its tests, which read PLexus's
  answers, against the types PLexus publishes: a file it checks says
  `// @ts-check`, and `tsconfig.json` names where it starts.
- CI runs both on Linux and Windows, on the oldest Node `engines` takes and
  on the one the release is published with.

## Issues and pull requests

Read `CONTRIBUTING.md` before opening either. `gh issue create --body` and
`gh pr create --body` skip the forms in `.github/`: write their headings
yourself.
