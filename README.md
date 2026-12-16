# pharo-agent

The Pharo Agent plugin is the [`plugin`](plugin) folder:
[its page](plugin/README.md) describes it and says how to install it in
Claude Code and VS Code. This repository also holds the installer that sets
it up in other agent hosts, the command that reports a problem with the
tools, and what builds, tests and releases them.

## Other agent hosts

They need what [the plugin's page](plugin/README.md#requirements) lists. A
host that does not take the whole plugin gets what it needs written into the
project by the plugin's installer. Run it in the project's directory, [where
you start the agent](plugin/README.md#where-to-start-the-agent):

```sh
npx --yes @evref-bl/pharo-agent@latest install
```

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
| `junie` | `.agents/skills` | `.junie/mcp/mcp.json` |
| `kiro` | `.kiro/skills` | `.kiro/settings/mcp.json` |
| `qwen` | `.agents/skills` | `.qwen/settings.json` |
| `amp` | `.agents/skills` | `.amp/settings.json` |
| `zed` | `.agents/skills` | `.zed/settings.json` |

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
Codex gives up after one minute by default: tests and loads run longer.

## From a terminal alone

An agent that has a terminal but no MCP host, as in some cloud sandboxes, makes
and runs images with PLexus's commands and calls an image's tools over HTTP.
In a sandbox whose home directory is read-only, set `HOME` to a directory it
can write to first: npm, PLexus and Pharo keep files there.

Create an image and start it, in the project's directory:

```sh
npx --yes @evref-bl/plexus@latest image create parser --project . --disposable
npx --yes @evref-bl/plexus@latest image start parser --project .
```

The start answers with the image's URL, in `endpoint.url`. Call a tool there:

```sh
curl -s "$URL" \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"evaluate","arguments":{"code":"6 * 7"}}}'
```

```json
{"jsonrpc":"2.0","result":{"content":[{"text":"42","type":"text"}]},"id":1}
```

The answer of a tool that failed holds `"isError":true`. The method
`tools/list` gives the common tools with their arguments, and the tool
`tool_search` finds the others, such as `repository_attach`, which attaches the
project's repository to export code to it.

Stop the image when the work is done, which deletes a disposable one:

```sh
npx --yes @evref-bl/plexus@latest image stop parser --project .
```

To keep an image, create it without `--disposable` and stop it with `--save`.
The installer above writes the skills for such an agent too.

## Report a problem

When the Pharo tools misbehave in a Claude Code session, `report` builds the
page of that session, from which you export the report for the maintainers:

```sh
npx --yes @evref-bl/pharo-agent@latest report                    # the recent sessions
npx --yes @evref-bl/pharo-agent@latest report --session latest   # the last one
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
