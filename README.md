# pharo-agent

The Pharo Agent plugin is the [`plugin`](plugin) folder: [its
page](plugin/README.md) describes it and says how to install it in Claude
Code, VS Code, Codex and Antigravity. This repository also holds the installer
that sets it up in other agent hosts, the command that reports a problem with
the tools, and what builds, tests and releases them.

## Other agent hosts

They need what [the plugin's page](plugin/README.md#requirements) lists. A
host that does not take the whole plugin gets what it needs written into the
project by the plugin's installer. Run it in the project's directory, [where
you start the agent](plugin/README.md#where-to-start-the-agent):

```sh
npx --yes "--prefix=~//" --location=global --global=false @evref-bl/pharo-agent@latest install
```

The three options after `--yes` keep `npx` from reading the project's npm
files, such as its `.npmrc`, which could stop the command or change what it
runs. The commands on this page and the server the installer declares all take
them. Keep the quotes: npm reads `~//` as the root of the drive your home
folder is on, and some shells would read it as the home folder.

It copies the skills into `.agents/skills` and adds the `pharo` server,
running the PLexus the release pins, to `.mcp.json`, which most hosts read.
It prints the server's command for a host that takes it in its own MCP
settings instead.

A host that reads them elsewhere takes `--host`, which writes the skills and
the server where its documentation says:

| `--host` | Skills | Server |
| --- | --- | --- |
| `codex` | `.agents/skills` | `.codex/config.toml` |
| `opencode` | `.agents/skills` | `opencode.json` |
| `copilot` | `.github/skills` | `.mcp.json` |
| `cursor` | `.agents/skills` | `.cursor/mcp.json` |
| `devin` | `.agents/skills` | `.devin/mcp_config.json` |
| `factory` | `.agents/skills` | `.factory/mcp.json` |
| `gemini` | `.agents/skills` | `.gemini/settings.json` |
| `antigravity` | `.agents/skills` | `.agents/mcp_config.json` |
| `junie` | `.agents/skills` | `.junie/mcp/mcp.json` |
| `kiro` | `.kiro/skills` | `.kiro/settings/mcp.json` |
| `qwen` | `.agents/skills` | `.qwen/settings.json` |
| `amp` | `.agents/skills` | `.amp/settings.json` |
| `zed` | `.agents/skills` | `.zed/settings.json` |
| `juggler` | `.agents/skills` | `.juggler/mcp.json` |

It keeps everything else those files hold, skills of your own included, and
leaves a file it cannot read, such as JSON with comments, to you, printing the
entry to put in. OpenCode reads `opencode.json` and `opencode.jsonc` together:
the entry goes in the one that lists the server, else in `opencode.jsonc`
beside an `opencode.json` with comments.
Running it again installs the latest release over what it wrote, which
`.pharo-agent.json` beside the skills records. Committed, these files give
every clone the same setup.

Codex, OpenCode, Junie and Zed start the server in the project, which their
entry names as `.`. Another host gives the server its project as MCP roots;
one that does not is asked for it by the server at the first call.

Codex reads `.codex/config.toml` only in a project it trusts, which it asks
the first time it starts there; until then the skills arrive without the
server. Its entry waits up to 30 minutes for a call, as Claude Code does, where
Codex gives up after 5 minutes by default: tests and loads can run longer.
Codex also takes [the whole plugin](plugin/README.md#installing), with that
default. Where you have the plugin, turn it off in the project, as its page
says.

## From a terminal alone

An agent without an MCP host runs
[PLexus's commands](https://github.com/Evref-BL/PLexus/blob/main/docs/commands.md):

```sh
npx "--prefix=~//" --location=global --global=false @evref-bl/plexus image create parser
npx "--prefix=~//" --location=global --global=false @evref-bl/plexus image start parser
npx "--prefix=~//" --location=global --global=false @evref-bl/plexus image call parser evaluate '{"code": "6 * 7"}'
npx "--prefix=~//" --location=global --global=false @evref-bl/plexus image stop parser
```

## Report a problem

When the Pharo tools misbehave in a Claude Code session, `report` builds the
page of that session, from which you export the report for the maintainers:

```sh
npx --yes "--prefix=~//" --location=global --global=false @evref-bl/pharo-agent@latest report                    # the recent sessions
npx --yes "--prefix=~//" --location=global --global=false @evref-bl/pharo-agent@latest report --session latest   # the last one
```

It writes the page in the `pharo-agent-reports` folder of your home folder,
outside any project, and says where; `--out` names another file, `~` standing
for your home folder in any shell.

It is [coding-agent-timeline](https://github.com/Evref-BL/coding-agent-timeline#report-a-session)'s
report, with each call's arguments and answer, and what the tools say of the
machine: the plugin's and PLexus's versions, the project's images the
session used, the errors they logged then and the end of what their starts
printed. The page holds the session's prompts and stays on your machine; its
**Export view** saves what you tick of it as the report to send, the logs
left out until you tick them. A report goes privately to a maintainer who asks
for it, never in an issue or anywhere public. The pharo-feedback skill offers
to build it when an issue needs more than its body can show.
