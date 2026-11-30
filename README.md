# pharo-agent

Develop in [Pharo](https://pharo.org), the live object-oriented language
inspired by Smalltalk, where code changes inside the running program, its
image. The agent creates, starts, stops and deletes images, and works inside
the running ones as Pharo's own tools do: it reads and changes classes and
methods, finds senders, runs tests, applies refactorings and critiques, and
commits with Iceberg, Pharo's Git client.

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

- Node 22.15 or later, with `node` and `npm` on the `PATH` the agent host
  runs with.
- [Pharo Launcher](https://pharo-project.github.io/pharo-launcher/), which is
  where templates and VMs come from.
- Network access to create an image: the Launcher downloads its template and
  VM, and the image loads MCP from GitHub.

## Installing

### Claude Code

```text
/plugin marketplace add Evref-BL/pharo-agent-plugin
/plugin install pharo-agent@evref-bl
```

The marketplace installs the latest release, and installing writes nothing
into the project. A new release arrives at the next session once auto-update
is on for the marketplace, under **Marketplaces** in `/plugin`. Otherwise
`/plugin` updates it under **Installed**, as does
`claude plugin update pharo-agent@evref-bl` in a shell.

To enable it only where Pharo work happens, install it for the project, in
each clone:

```sh
claude plugin marketplace add Evref-BL/pharo-agent-plugin
claude plugin install pharo-agent@evref-bl --scope project
```

### Codex and OpenCode

Neither takes the whole plugin: Codex does not tell a plugin's server which
project it serves, and OpenCode has no plugins of this kind. The plugin's
installer writes what each needs into the project instead. Run it there:

```sh
npx --yes @evref-bl/pharo-agent@latest install --host codex
npx --yes @evref-bl/pharo-agent@latest install --host opencode
```

It copies the skills into `.agents/skills`, and adds the `pharo` server,
running the PLexus the release pins, to `.codex/config.toml` or
`opencode.json`, keeping everything else they hold, skills of your own
included. Running it again installs the latest release over what it wrote,
which `.agents/skills/.pharo-agent.json` records. Committed, these files give
every clone the same setup.

Codex reads `.codex/config.toml` only in a project it trusts, which it asks
the first time it starts there; until then the skills arrive without the
server. In OpenCode the entry sets `codemode: false`, which keeps OpenCode
from hiding its tools inside `execute`.

## What the agent gets

**Images of its own.** The `image_*` tools list the launcher's templates,
create an image from one, start, stop and delete it, and list the images and
which run. A project's images are those of its scope, the name of the
project's directory, so projects whose directories share a name share their
images. An image takes one writer, so an agent creates one per subject rather
than share one.
[PLexus's documentation](https://github.com/Evref-BL/PLexus/blob/v1.4.0/docs/mcp-server.md)
says what each tool does.

**The tools of each running image.** Every call names the image it is for: a
call that names none goes to the only image running, which may be another
session's. The common tools are listed; the image searches the rest itself,
so their schemas stay out of the context. What exists depends on the MCP the
image holds.

**Pharo guidance.** MCP's `pharo-*` skills, and its guide as the
`pharo-guide` skill, which says what to check first and which skill or
reference fits a task.

**A way to report what got in its way.** The `pharo-feedback` skill has the
agent look back over the conversation for tool calls that failed, misled it
or needed a workaround, and for steps the guidance never asked for, and draft
issues for the tools' maintainers, or a pull request where the fix is small.
It searches for existing issues first, and files only what you approve.

## What you can ask

Ask in your own words; the agent picks the tools. For example:

- "Create a Pharo 14 image for this project and load its baseline from
  `src`."
- "Find the senders of `#printOn:` in the `MyApp-Core` package, then run its
  tests."
- "Rename the class `OrderLine` to `InvoiceLine`, run the package's tests,
  and export the change to the repository."
- "`ParserTest>>#testEmptyInput` fails: find out why, fix it, and show me
  the diff."

## What it runs and reaches

Installing the plugin in Claude Code installs its npm dependencies,
`@evref-bl/plexus` and `@evref-bl/pharo-mcp` with theirs, from
`registry.npmjs.org`: the exact versions `package-lock.json` pins, without
install scripts. The server is `node` running PLexus from them. PLexus runs
Pharo Launcher and the Pharo VMs it downloads; the `pharo-ci-repro` skill
runs Docker.

PLexus talks to the images it starts over `127.0.0.1` only. Beyond that, the
plugin and its skills reach these hosts, which `.claude-plugin/plugin.json`
declares under `network.hosts`:

| Host | When |
| --- | --- |
| `files.pharo.org`, `mooc.pharo.org`, `rmod-files.lille.inria.fr`, `github.com`, `*.githubusercontent.com` | Pharo Launcher fetches its template list from `files.pharo.org`, then the template and VM an image is created from, from where that list says. |
| `github.com` | A new image clones [MCP](https://github.com/Evref-BL/MCP) and its dependencies; a project the agent loads is cloned from its repository. |
| `api.github.com` | The `pharo-feedback` skill searches and, once you approve, files issues with `gh`. |
| `registry-1.docker.io`, `auth.docker.io`, `production.cloudflare.docker.com`, `get.pharo.org` | The `pharo-ci-repro` skill pulls the smalltalkCI Docker image, which downloads a Pharo image. |

A project the agent loads may name other hosts in its baseline. Nothing is
sent anywhere else, except traces, when you configure an exporter (below).

## Tracing

PLexus traces the calls it serves with OpenTelemetry once its settings name an
exporter, and sends nothing otherwise.
[PLexus's observability guide](https://github.com/Evref-BL/PLexus/blob/v1.4.0/docs/observability.md)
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
  with `node` and `npm` on the `PATH` it runs with. In Claude Code, `/mcp`
  shows the server's state.
- **An image cannot be created.** Pharo Launcher must be installed and the
  hosts above reachable; `image_templates` lists what it can create from.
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
