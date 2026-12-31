import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const [checkout, revision] = process.argv.slice(2);
if (!checkout || (revision && !/^[a-f0-9]{40}$/.test(revision)))
  throw Error("Pass a Biotech checkout and optionally a full commit SHA to update");
const cwd = resolve(checkout);
const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const dir = new URL("../vendor/biotech/", import.meta.url);
const manifest = new URL("source.json", dir);
const file = new URL("biotech-profile-v1.mjs", dir);
const pin = revision ? null : JSON.parse(readFileSync(manifest, "utf8"));
const commit = git("rev-parse", "HEAD");
if (commit !== (revision ?? pin.commit) || git("status", "--porcelain"))
  throw Error("Use a clean Biotech checkout at the requested commit");
const pkg = JSON.parse(readFileSync(resolve(cwd, "package.json"), "utf8"));
if (pkg.name !== "biotech-hydractrl" || pkg.scripts.build !== "node tools/build.mjs")
  throw Error("Review upstream build changes before updating");
// Same entry point as npm run build, without invoking a platform-specific shell.
execFileSync(process.execPath, ["tools/build.mjs"], { cwd, stdio: "inherit" });
const bytes = readFileSync(resolve(cwd, "dist/biotech-profile-v1.mjs"));
const source = {
  repository: "https://github.com/S4b40t/Biotech",
  commit,
  version: pkg.version,
  sha256: createHash("sha256").update(bytes).digest("hex"),
};
if (revision) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, bytes);
  writeFileSync(manifest, JSON.stringify(source, null, 2) + "\n");
} else if (JSON.stringify(pin) !== JSON.stringify(source) || !readFileSync(file).equals(bytes)) {
  throw Error("Generated profile or source metadata differs from the vendored copy");
}
console.log(revision ? "Updated" : "Verified", source);
