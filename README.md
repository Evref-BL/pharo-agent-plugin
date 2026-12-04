# pharo-agent

The Pharo Agent plugin is the [`plugin`](plugin) folder:
[its page](plugin/README.md) describes it and says how to install it in
Claude Code. This repository also holds the installer that sets it up in
Codex and OpenCode, and what builds, tests and releases both.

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
