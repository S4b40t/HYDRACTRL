import { executeSketch } from "./sketchRunner.js";
import { test, expect } from "bun:test";
import { openSetup, setupKey } from "./setupStore.js";
import { metadata, compareVersions, comparison, filename, readSetup, label } from "./setupFiles.js";
function profile(a, b, legacy = "") {
  const data = new Map([["hydractrl-setup-code", legacy]]);
  for (const [id, setup] of Object.entries({ a, b }))
    if (setup !== undefined)
      data.set("hydractrl-performance-" + id, JSON.stringify({ editor: { setup } }));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  };
}
test("Shared source survives restart and never changes running revisions", () => {
  const p = profile(),
    s = openSetup(p);
  expect(s.shared).toBe(true);
  s.write("a", "first");
  expect(s.read("b")).toBe("first");
  s.ranA("first");
  s.write("b", "second");
  expect(openSetup(p).read("a")).toBe("second");
  expect(openSetup(p).lastA).toBe("first");
  s.split();
  expect(s.read("b")).toBe("second");
  s.merge();
  expect(s.shared).toBe(true);
});
test("migrate single, identical, placeholder and divergent sources idempotently", () => {
  for (const p of [
    profile(undefined, undefined, "x"),
    profile("x", "x"),
    profile("", "x"),
    profile("x"),
    profile(
      "// Setup code runs once before main code\n// Use this for audio settings, global variables, etc.\n// This only persists in your browser and will not be exported to JSON.\n\n",
      "x",
    ),
  ]) {
    expect(openSetup(p).read("a")).toBe("x");
    expect(openSetup(p).shared).toBe(true);
  }
  const p = profile("one", "two", "legacy"),
    s = openSetup(p);
  expect(s.shared).toBe(false);
  s.merge();
  expect(openSetup(p).read("b")).toBe("two");
  s.merge("b");
  expect(openSetup(p).read("a")).toBe("two");
  expect(p.getItem("hydractrl-setup-code")).toBe("legacy");
  expect([...p.data.values()]).toContain(JSON.stringify({ a: "one", b: "two" }));
  s.split();
  s.write("a", "three");
  expect(s.read("b")).toBe("two");
  p.setItem = () => {};
  expect(() => s.merge("a")).toThrow();
  expect(s.shared).toBe(false);
  expect(JSON.parse(p.getItem(setupKey)).a).toBe("three");
});
const code =
  "\uFEFF/**\r\n * @setup Biotech\r\n * @version 1.20.2\r\n * @author M4n0\r\n * @released 2026-12-23\r\n */\r\nawait Promise.resolve();throw Error('never execute');\r\n";
test("header only, legacy art, filenames and discrepancy", () => {
  expect(metadata(code)).toEqual({
    setup: "Biotech",
    version: "1.20.2",
    author: "M4n0",
    released: "2026-12-23",
  });
  expect(label("/*\n | BIOTECH v1.20.1 |\n*/\n// v1.9.2")).toBe("Biotech v1.20.1");
  expect(label("// CHANGELOG\n// BIOTECH v2.0.0")).toBe("Unversioned Setup");
  expect(filename(code)).toBe("HYDRACTRL_Setup_v1.20.2_Biotech.js");
  expect(filename("x")).toBe("HYDRACTRL_Setup.js");
  expect(comparison(code, code + " ")).toContain("different contents");
});
test("semantic precedence", () => {
  for (const [a, b] of [
    ["1.10.0", "1.9.0"],
    ["1.0.0", "1.0.0-rc"],
    ["2.0.0-a.10", "2.0.0-a.2"],
  ]) {
    expect(compareVersions(a, b)).toContain("Newer");
    expect(compareVersions(b, a)).toContain("downgrade");
  }
  expect(compareVersions("1.0.0+1", "1.0.0")).toContain("Same");
  expect(compareVersions("1.00.0", "1.0.0")).toContain("Unknown");
});
test("strict UTF8, no evaluation, byte-faithful import", async () => {
  expect(await readSetup(new File([code], "test.js"))).toBe(code);
  for (const f of [
    new File(["x"], "x.txt"),
    new File([" "], "x.js"),
    new File(["const ="], "x.js"),
    new File([new Uint8Array([255])], "x.js"),
  ])
    await expect(readSetup(f)).rejects.toThrow();
});
test("Shared Setup allocates distinct runtime objects on every output", async () => {
  const a = { hush() {} },
    b = { hush() {} };
  const sketch = { setup: "const box={value:1};", main: "hydra.box=box;" };
  for (const h of [a, b]) expect((await executeSketch(h, sketch)).success).toBe(true);
  a.box.value = 9;
  expect(b.box.value).toBe(1);
});
