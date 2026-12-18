import fs from "node:fs";

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) {
  throw new Error("Expected a release SemVer version.");
}

const manifests = [
  "package.json",
  "plugin/plugin.json",
  "plugin/.claude-plugin/plugin.json",
  "plugin/.antigravity-plugin/plugin.json",
];
for (const file of manifests) {
  const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
  manifest.version = version;
  fs.writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
}

