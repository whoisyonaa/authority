import { readFileSync } from "node:fs";

const read = (name) => JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url), "utf8"));
const tag = process.argv[2];
const manifest = read("manifest.json");
const pkg = read("package.json");
const lock = read("package-lock.json");
const versions = read("versions.json");
const semver = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

if (
  !tag ||
  !semver.test(tag) ||
  manifest.id !== "authority" ||
  manifest.name !== "Authority" ||
  pkg.name !== "authority" ||
  lock.name !== pkg.name ||
  lock.packages?.[""]?.name !== pkg.name ||
  manifest.version !== tag ||
  pkg.version !== tag ||
  lock.version !== tag ||
  lock.packages?.[""]?.version !== tag ||
  !semver.test(manifest.minAppVersion) ||
  versions[tag] !== manifest.minAppVersion
) {
  console.error("Release tag, manifest, package, lockfile and Obsidian version table must agree.");
  process.exitCode = 1;
} else {
  console.log(`Authority ${tag}; minimum Obsidian ${manifest.minAppVersion}.`);
}
