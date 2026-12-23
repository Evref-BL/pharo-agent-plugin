# Pharo Agent

Create and run [Pharo](https://pharo.org) images, then browse, change, test
and refactor their code live.

## What it is made of

The plugin declares one MCP server and carries skills. The work is done by:

- [PLexus](https://github.com/Evref-BL/PLexus), whose `plexus mcp` is the
  server: the image tools, and the tools of every running image, passed
  through.
- [MCP for Pharo](https://github.com/Evref-BL/MCP), the server inside each
  image, which works through Pharo's own compiler, refactorings, SUnit,
  Iceberg and Epicea. Its Pharo skills and guide are this plugin's skills,
  copied from the release PLexus loads into the images it creates.

Each release pins one PLexus release and the MCP release that PLexus loads
into the images it creates.

## Requirements

- Node 22.15 or later, with `node`, `npm` and `npx` on the `PATH` the agent
  host runs with.
- Network access to create an image: PLexus downloads its template and VM,
  and the image loads MCP from GitHub.
- A home directory that can be written to: npm, PLexus and Pharo keep files
  there.

## Installing

In Claude Code 2.1.275 or later:

```text
/plugin install pharo-agent --marketplace Evref-BL/pharo-agent-plugin
```

This adds the `evref-bl` marketplace and installs its latest release of
`pharo-agent`, writing nothing into the project. A new release arrives at the
next session once auto-update is on for the marketplace, under
**Marketplaces** in `/plugin`. Otherwise `/plugin` updates it under
**Installed**, as does `claude plugin update pharo-agent@evref-bl` in a
shell. The Claude desktop app keeps plugin updates off: there, update it with
that command.

To enable it only where Pharo work happens, install it for the project, in
each clone:

```sh
claude plugin install pharo-agent --marketplace Evref-BL/pharo-agent-plugin --scope project
```

In VS Code, Copilot's agent installs it from the same marketplace, in the
chat:

```text
/plugin marketplace add Evref-BL/pharo-agent-plugin
/plugin install pharo-agent@evref-bl
```

In Codex 0.179 or later:

```sh
codex plugin marketplace add Evref-BL/pharo-agent-plugin --ref stable
codex plugin add pharo-agent@evref-bl
```

Codex updates the plugin when it starts. It does not tell the server which
project you work in, so the server asks the agent at the first call.

Codex stops a plugin's call after 5 minutes. In a project whose tests or loads
run longer, run
[the installer](https://github.com/Evref-BL/pharo-agent-plugin#other-agent-hosts),
which allows 30 minutes, and turn the plugin off in that project's
`.codex/config.toml`:

```toml
[plugins."pharo-agent@evref-bl"]
enabled = false
```

In Antigravity's CLI, run this, and again to update:

```sh
agy plugin install https://github.com/Evref-BL/pharo-agent-plugin/tree/stable/plugin
```

Other agent hosts take it through
[its installer](https://github.com/Evref-BL/pharo-agent-plugin#other-agent-hosts).

## Where to start the agent

In your project's directory, the one you work in: the images the agent
creates belong to it. When that directory is in a git repository, each image
the agent creates has the repository attached: that is where the agent
exports the code it writes in the image, as Tonel files.

When an image of yours has that clone registered in Iceberg, give the agent a
worktree of it and start the agent there, so that each checkout has one
writer:

```sh
git worktree add ../shop-parser -b parser
```

The agent's branch is then in your clone's repository at once: your image's
Iceberg shows its commits without a push.

## What the agent gets

**Images of its own.** The `image_*` tools list the templates files.pharo.org
publishes, create an image from one, start, stop and delete it, and list the
images and which run. The agent works only in those, never in yours. To watch
one, ask the agent to start it with its window (`display: interactive`), or
set `PLEXUS_DISPLAY=interactive` in the environment the host runs with for
every image: Iceberg there shows its changes. A project's images are those of
its scope, the name of the project's directory and a hash of its path, so each
directory has its own. An image takes one writer, so an agent creates one per
subject rather than share one. [PLexus's
documentation](https://github.com/Evref-BL/PLexus/blob/v1.15.0/docs/mcp-server.md)
says what each tool does.

**The tools of each running image.** Every call names the image it is for: a
call that names none goes to the only image running, which may be another
session's. The common tools are listed; the image searches the rest itself,
so their schemas stay out of the context. What exists depends on the MCP the
image holds.

**Pharo guidance.** MCP's `pharo-*` skills, each opened when the task it
names comes up.

**A way to go on when the server does not start.** The `pharo-tools-missing`
skill has the agent find out why, tell you, and reach the images with
PLexus's commands meanwhile.

**A way to report what got in its way.** The `pharo-feedback` skill has the
agent look back over the conversation for tool calls that failed, misled it
or needed a workaround, and for steps the guidance never asked for, and draft
issues for the tools' maintainers, or a pull request where the fix is small.
It searches for existing issues first, and files only what you approve.

## What you can ask

Ask in your own words; the agent picks the tools. For example:

- "Create a Pharo 14 image for this project and load its baseline."
- "Find the senders of `#printOn:` in the `MyApp-Core` package, then run its
  tests."
- "Rename the class `OrderLine` to `InvoiceLine`, run the package's tests,
  and export the change to the repository."
- "`ParserTest>>#testEmptyInput` fails: find out why, fix it, and show me
  the diff."

## What it runs and reaches

Installing the plugin installs nothing: its folder holds manifests, a server
declaration and skills. The server is the PLexus release the plugin pins,
which `npx` fetches at its first start, with the latest dependencies PLexus's
ranges allow, and runs. It runs that release whatever npm files the project
has: `--prefix=~//`, in the declaration, has `npx` look for them at the root
of the drive your home folder is on instead, and `--location=global
--global=false` has it skip the `.npmrc` there too. PLexus runs the Pharo VMs it
downloads; the `pharo-ci-repro` skill runs Docker.

PLexus talks to the images it starts over `127.0.0.1` only. Beyond that, the
plugin and its skills reach these hosts:

| Host | When |
| --- | --- |
| `registry.npmjs.org` | `npx` fetches PLexus and its dependencies the first time the server starts after an update. |
| `files.pharo.org`, `mooc.pharo.org`, `rmod-files.lille.inria.fr`, `github.com`, `*.githubusercontent.com` | PLexus reads the template catalog on `files.pharo.org`, then downloads the template an image is created from where the catalog says, and its VM from `files.pharo.org`. |
| `github.com` | A new image clones [MCP](https://github.com/Evref-BL/MCP) and its dependencies; a project the agent loads is cloned from its repository. |
| `api.github.com` | The `pharo-feedback` skill searches and, once you approve, files issues with `gh`. |
| `registry-1.docker.io`, `auth.docker.io`, `production.cloudflare.docker.com`, `get.pharo.org` | The `pharo-ci-repro` skill pulls the smalltalkCI Docker image, which downloads a Pharo image. |

A project the agent loads may name other hosts in its baseline. Nothing is
sent anywhere else, except traces, when you configure an exporter (below).

## Tracing

PLexus traces the calls it serves with OpenTelemetry once its settings name an
exporter, and sends nothing otherwise.
[PLexus's observability guide](https://github.com/Evref-BL/PLexus/blob/v1.15.0/docs/observability.md)
says where the settings go and what each span holds.

## Privacy

The plugin collects nothing about you, and sends nothing about you or your
code anywhere: no analytics, and no telemetry unless you set it up. Images,
the code in them and what they log stay on your machine until you delete
them. Only this leaves it:

- the requests for the downloads and clones that
  [What it runs and reaches](#what-it-runs-and-reaches) lists;
- the issues and pull requests `pharo-feedback` drafts, filed on GitHub under
  your account once you approve each one;
- traces, to an exporter you configure yourself ([Tracing](#tracing)).

## Troubleshooting

- **The `pharo` server does not start.** The host needs Node 22.15 or later,
  with `node`, `npm` and `npx` on the `PATH` it runs with, and its first
  start needs `registry.npmjs.org`. Ask the agent why the Pharo tools are
  missing, or run the server's command yourself, which prints npm's error:

  ```sh
  npx --yes "--prefix=~//" --location=global --global=false @evref-bl/plexus@1.15.0 --version
  ```

  In Claude Code, `/mcp` shows the server's state and connects it again.
  Claude Code skips a server that failed for 15 minutes, in every session.
- **npm needs a registry or a proxy of yours.** The server's `npx` reads the
  settings of your user, in `~/.npmrc` and the `npm_config_*` variables. It
  reads neither the project's `.npmrc` nor the file `npm config set
  --location=global` writes for the whole machine. When your registry is only
  in that file, name the file in your `~/.npmrc`, with the path that `npm
  config get globalconfig` prints: `globalconfig=<path>`.
- **The project installs Node as a package.** In a project with npm's `node`
  package in its `node_modules`, the server runs on that Node, which must be
  22.15 or later too. When it is older, start the agent in a worktree without
  `node_modules`. `pharo-agent install` and `pharo-agent report` run on npm's
  own Node there.
- **An `npm install` that Pharo code runs does not reach the project.** An
  image inherits the server's npm options, with which npm installs for the
  whole machine. Run npm outside the image, or without the variables
  `npm_config_location` and `npm_config_prefix`.
- **An image takes no calls, or a stop lost changes.** Ask the agent to
  recover it: the `pharo-mcp-recovery` skill keeps the image's files, logs
  and change history before it restarts or replaces it.
- **A call reaches the wrong image.** Name the image; `image_list` says which
  run.
- **A tool fails or misleads the agent.** Ask it for feedback on the Pharo
  tools: `pharo-feedback` drafts the issue.

## Support

- Questions and bugs:
  [issues](https://github.com/Evref-BL/pharo-agent-plugin/issues) on this
  repository.
- Security: report a vulnerability privately with **Report a vulnerability**
  on this repository's **Security** tab, not in an issue.

## Versions

A major release changes what a user of the plugin relies on:

- the plugin's name, its marketplace's, the server's name `pharo`, and the
  skills' names;
- the tools it serves, the image tools and those of the images it creates, by
  name and arguments, as PLexus and MCP version them.

The skills, and the tools' descriptions and answers, are text for a model,
whose wording may change in any release.
