import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, unlink, rmdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { saveExport } from "./saveExport.js";
test("native save, cancellation, failed replacement and cleanup", async () => {
  const dir = await mkdtemp(join(process.env.HYDRA_EXPORT_TEST_ROOT || tmpdir(), "hydra-save-"));
  try {
    for (const name of ["Biotech_v2.0.0-alpha.39.js", "collection.json"]) {
      const filePath = join(dir, name),
        pick = async () => ({ filePath });
      try {
        assert.equal(await saveExport(pick, name, "α"), "saved");
        assert.equal(await saveExport(() => ({ canceled: true }), name, "x"), "cancelled");
        await assert.rejects(
          saveExport(pick, name, "x", async () => {
            throw Error("locked");
          }),
          /locked/,
        );
        assert.equal(await readFile(filePath, "utf8"), "α");
        assert.deepEqual(await readdir(dir), [name]);
        await saveExport(pick, name, "new");
        assert.equal(await readFile(filePath, "utf8"), "new");
      } finally {
        await unlink(filePath).catch(() => {});
      }
    }
    await assert.rejects(saveExport(null, "../x.js", ""), /Invalid/);
  } finally {
    await rmdir(dir);
  }
});
