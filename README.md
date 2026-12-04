# pharo-agent

The Pharo Agent plugin is the [`plugin`](plugin) folder:
[its page](plugin/README.md) describes it and says how to install it in
Claude Code. This repository also holds the installer that sets it up in
other agent hosts, and what builds, tests and releases both.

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
leaves a file that is not plain JSON to you, printing the entry to add.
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
