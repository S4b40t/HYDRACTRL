import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PORTABLE_PORT, configurePortable } from "./portable.js";

describe("configurePortable", () => {
  let dir;
  let packageDir;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "hydractrl-portable-test-"));
    packageDir = join(dir, "app");
    mkdirSync(packageDir);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function fixture({ packed = true, portable = true, supplied = "" } = {}) {
    const paths = new Map([["exe", join(dir, "HYDRACTRL.exe")]]);
    const switches = new Map([["user-data-dir", supplied]]);
    writeFileSync(
      join(packageDir, "package.json"),
      JSON.stringify({ hydractrlPortable: portable }),
    );
    return {
      isPackaged: packed,
      getAppPath: () => packageDir,
      getPath: (key) => paths.get(key),
      setPath: (key, value) => paths.set(key, value),
      commandLine: {
        getSwitchValue: (key) => switches.get(key),
        appendSwitch: (key, value) => switches.set(key, value),
      },
    };
  }

  test("does not initialize a profile for development or the standard installer", () => {
    expect(configurePortable(fixture({ packed: false }))).toBeNull();
    expect(configurePortable(fixture({ portable: false }))).toBeNull();
    expect(existsSync(join(dir, "portable-data"))).toBe(false);
  });

  test("stores session and settings beside the executable on a fixed local port", () => {
    const app = fixture();
    const result = configurePortable(app);
    expect(result.port).toBe(PORTABLE_PORT);
    expect(existsSync(result.path)).toBe(true);
    expect(app.getPath("userData")).toBe(result.path);
    expect(app.getPath("sessionData")).toBe(result.path);
    expect(app.commandLine.getSwitchValue("user-data-dir")).toBe(result.path);
  });

  test("rejects a custom data directory before initializing the profile", () => {
    expect(() => configurePortable(fixture({ supplied: join(dir, "different-profile") }))).toThrow(
      "Remove --user-data-dir",
    );
    expect(existsSync(join(dir, "portable-data"))).toBe(false);
  });
});
