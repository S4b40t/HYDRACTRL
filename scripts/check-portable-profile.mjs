import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
const read = (path) => readFileSync(new URL("../" + path, import.meta.url));
const source = JSON.parse(read("vendor/biotech/source.json"));
const bundled = read("vendor/biotech/biotech-profile-v1.mjs");
assert.equal(createHash("sha256").update(bundled).digest("hex"), source.sha256);
assert.match(
  read("src/client/core/biotechProfile.js").toString(),
  /export { profile } from "\.\.\/\.\.\/\.\.\/vendor\/biotech\/biotech-profile-v1\.mjs"/,
);
assert.ok(bundled.equals(readFileSync(process.argv[2])), "Generated and vendored profiles differ");
console.log("Verified profile", source);
