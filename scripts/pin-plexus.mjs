import fs from "node:fs";

// The server runs the PLexus release package.json pins, the skill for when it
// does not start runs the same one, and the plugin's page links PLexus's
// documentation as of that release: every place it is named moves with the pin.
const plexus = JSON.parse(fs.readFileSync("package.json", "utf8")).devDependencies["@evref-bl/plexus"];
for (const file of [
  "plugin/.mcp.json",
  "plugin/mcp.json",
  "plugin/mcp_config.json",
  "plugin/README.md",
  "plugin/skills/pharo-tools-missing/SKILL.md",
]) {
  const text = fs.readFileSync(file, "utf8");
  fs.writeFileSync(
    file,
    text
      .replaceAll(/(Evref-BL\/PLexus\/(?:blob|tree)\/)[^/\s)]+/g, `$1v${plexus}`)
      .replaceAll(/(@evref-bl\/plexus@)[^"\s]+/g, `$1${plexus}`),
  );
}
