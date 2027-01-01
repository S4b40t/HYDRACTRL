import { randomUUID } from "node:crypto";
import { open, rename, unlink } from "node:fs/promises";
import { dirname, join, extname } from "node:path";

export async function saveExport(pick, name, text, commit = rename) {
  if (
    typeof name !== "string" ||
    !/^[a-z0-9_+-][a-z0-9_.+-]*\.(js|json)$/i.test(name) ||
    typeof text !== "string"
  )
    throw Error("Invalid export");
  const extension = extname(name).slice(1);
  const { canceled, filePath } = await pick({
    defaultPath: name,
    filters: [{ name: extension === "js" ? "Setup" : "Collection", extensions: [extension] }],
  });
  if (canceled) return "cancelled";
  if (
    !filePath ||
    extname(filePath).toLowerCase() !== "." + extension ||
    /:/.test(filePath.slice(2))
  )
    throw Error("Choose a ." + extension + " file");
  const temp = join(dirname(filePath), ".hydractrl-" + randomUUID() + ".tmp");
  const file = await open(temp, "wx");
  try {
    try {
      await file.writeFile(text);
      await file.sync();
    } finally {
      await file.close();
    }
    await commit(temp, filePath);
    return "saved";
  } catch (error) {
    await unlink(temp).catch(() => {});
    throw error;
  }
}
