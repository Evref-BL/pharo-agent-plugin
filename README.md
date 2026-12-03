# pharo-agent

The Pharo Agent plugin is the [`plugin`](plugin) folder:
[its page](plugin/README.md) describes it and says how to install it in
Claude Code. This repository also holds the installer that sets it up in
Codex and OpenCode, the command that reports a problem with the tools, and
what builds, tests and releases them.

## Codex and OpenCode

They need what [the plugin's page](plugin/README.md#requirements) lists, but
neither takes the whole plugin: Codex does not tell a plugin's server which
project it serves, and OpenCode has no plugins of this kind. The plugin's
installer writes what each needs into the project instead. Run it in the
project's directory, [where you start the
agent](plugin/README.md#where-to-start-the-agent):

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
server. Its entry waits up to 30 minutes for a call, as Claude Code does, where
Codex gives up after one minute by default: tests and loads run longer.

## Report a problem

When the Pharo tools misbehave in a Claude Code session, `report` builds the
page of that session, to share with the maintainers:

```sh
npx --yes @evref-bl/pharo-agent@latest report                    # the recent sessions
npx --yes @evref-bl/pharo-agent@latest report --session latest   # the last one
```

It is [coding-agent-timeline](https://github.com/Evref-BL/coding-agent-timeline#report-a-session)'s
report, with each call's arguments and answer, and what the tools say of the
machine: the plugin's and PLexus's versions, the project's images the
session used, the errors they logged then and the end of what their starts
printed. The page holds the session's
prompts and stays on your machine; its **Export view** saves what you tick
of it as the report to share, the logs left out until you tick them.
