---
name: pharo-feedback
description: Look back on how the Pharo tools served this conversation and propose GitHub issues for what failed, misled you or was missing. Use when the user asks for feedback on the Pharo tools or wants to report a problem with them. At the end of Pharo work in which a tool failed, misled you or needed a workaround, offer it once; never file anything unasked.
---

# Pharo tool feedback

The Pharo tools improve from what their users run into, and you saw this
conversation's tool calls more closely than anyone. Turn what got in your way
into issues the maintainers can act on.

## Look back

Go over this conversation's calls to the Pharo tools, and what the work left
behind, and keep what the tools or their guidance did wrong:

- a call failed with an error you could not have avoided: an internal error, a
  Smalltalk exception, a timeout;
- a call failed on your input, and its description, schema or error message
  led you there or did not say what was wrong;
- a search missed a tool that existed;
- an answer was wrong, partial, too large to use, or said less than you needed;
- a warning or the Pharo guidance sent you the wrong way;
- you fell back to evaluating code, a shell or the files because no tool did
  what you needed;
- one step took several attempts;
- nothing failed, but the guidance never asked for a step the work needed,
  which shows in what it left behind: images still running, or kept long
  after their work was done.

Leave out your own slips that a clear error caught, bugs in the user's project,
and passing trouble such as a network outage, unless the tool handled it badly.
If the conversation was summarized, say what you can no longer see rather than
reconstruct it.

Then ask the user whether a tool got in their way in a way you did not notice.

## Where each one goes

- The image's own tools, from classes, methods and tests to repositories,
  search and evaluation, and the Pharo guidance in this plugin's other
  skills: `Evref-BL/MCP`.
- Creating, starting, stopping and deleting images, the server's
  instructions, and the passing of calls between the host and an image:
  `Evref-BL/PLexus`.
- Installing and enabling the plugin, and this skill:
  `Evref-BL/pharo-agent-plugin`. Its maintainers move an issue to the
  component that owns it.

When the project loads an MCP of its own into the image, that project answers
for the image's tools.

## Before proposing

Look for the same problem among each repository's issues, open and closed:

```sh
gh issue list --repo Evref-BL/MCP --state all --search "<words>"
```

Where one exists, propose a comment adding what this conversation showed
instead of a new issue.

## Drafting

Read the repository's `CONTRIBUTING.md` and its issue forms, and follow them.
`gh issue create` skips the forms, so write the body under the headings of
the one that fits, as Markdown `###` headings:

```sh
gh api repos/Evref-BL/MCP/contents/CONTRIBUTING.md -H "Accept: application/vnd.github.raw"
gh api repos/Evref-BL/MCP/contents/.github/ISSUE_TEMPLATE --jq '.[].name'
gh api repos/Evref-BL/MCP/contents/.github/ISSUE_TEMPLATE/bug.yml -H "Accept: application/vnd.github.raw"
```

One issue per problem; findings that share a cause make one issue. Title it
with what goes wrong, in the tool's own terms. Keep the body short. Quote an
error, trimmed, and reproduce with the smallest call or steps.

Under the form's Version heading, give:

- the plugin's release: the `version` in its `plugin.json`, or the `release`
  in the `.pharo-agent.json` that `pharo-agent install` wrote beside the
  skills;
- the image's Pharo version;
- the Pharo MCP release the image holds, when `image_list` says it is older
  than the one new images get;
- the agent host you run in.

End with: "Reported through the pharo-agent feedback skill."

Issues are public. Leave out the project's code, its class, package and
image names, paths, URLs, and anything that identifies the user or their
organization: write `<image>` where a call named one.
Reproduce on Pharo's own classes, such as `Object` or `OrderedCollection`, or
describe the shape of what you had. When a problem cannot be shown without the
project's material, say so and let the user decide.

## The session's report

In Claude Code, when an issue needs more than its body can show, such as the
calls that led to it or an image's logs, offer to build this session's
report. It is private: it stays on the user's machine, and goes only to a
maintainer who asks for it, by the means they give. Never attach it to an
issue, link it or upload it anywhere.

Build it with:

```sh
npx --yes "--prefix=~//" --location=global --global=false @evref-bl/pharo-agent@latest report --session latest --keep details,fails
```

It writes the page in the `pharo-agent-reports` folder of the user's home
folder, outside the project, so that it is never committed, and its last line
says where.

It holds the calls, their tools, times and failures, what the tools say of
the machine, and the parts `--keep` names: `details,fails` leaves out the
prompts, your answers, and each call's arguments and answer. Add `depth` for
those, or `logs` for the images' logs, only where the problem needs them,
and say so. `--from` and `--to` keep only what ran between two times, such as
`14:05`. Tell the user where the report is, and to open it before sending
it: secrets, emails and names in it are blanked only as a best effort. Then
end the issue with: "A session report can be sent privately to a maintainer
who asks."

## Propose, then file

Show every draft in full, with its repository, and ask which to file. Where
the fix is small and clear, offer a pull request instead: contributions are
welcome. File or open only what the user names:

```sh
gh issue create --repo Evref-BL/MCP --title "<title>" --body-file <draft>
```

Without `gh` or its login, give each draft as a link that opens the form
already filled, `https://github.com/<owner>/<repo>/issues/new?template=<form>.yml&title=…&<field>=…`,
each field by the `id` its form gives it and each value URL-encoded, and let
the user submit it. A comment on an
existing issue goes the same way.

Report what was filed, with its link.
