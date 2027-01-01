import { checkSketchSyntax } from "./sketchRunner.js";

export function metadata(source) {
  const header = source.trimStart().match(/^\/\*([\s\S]*?)\*\//)?.[1] || "";
  const info = {};
  if (header.startsWith("*")) {
    for (const [, key, value] of header.matchAll(
      /^[ \t]*\*?[ \t]*@(setup|version|author|released)[ \t]+([^\r\n]+)/gm,
    )) {
      if (!info[key]) info[key] = value.trim();
    }
  } else {
    const banner = header.split(/changelog/i)[0].match(/^\s*\|\s*BIOTECH v([^\s|]+)\s*\|/im);
    if (banner && semver(banner[1])) return { setup: "Biotech", version: banner[1] };
  }
  return info;
}
export function label(source) {
  const { setup, version } = metadata(source);
  return version ? (setup || "Setup") + " v" + version : "Unversioned Setup";
}
export function filename(source) {
  const { setup, version } = metadata(source);
  const safe = (s) => s.replace(/[^A-Za-z0-9._+-]/g, "_").slice(0, 80);
  if (version && /^biotech$/i.test(setup)) return "Biotech_v" + safe(version) + ".js";
  return setup && version
    ? "HYDRACTRL_Setup_v" + safe(version) + "_" + safe(setup) + ".js"
    : "HYDRACTRL_Setup.js";
}
function semver(value) {
  const match =
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([\w-]+(?:\.[\w-]+)*))?(?:\+[\w-]+(?:\.[\w-]+)*)?$/.exec(
      value,
    );
  if (!match || value.includes("_")) return null;
  const pre = match[4]?.split(".") || [];
  if (pre.some((s) => /^0\d+$/.test(s))) return null;
  return [...match.slice(1, 4), ...pre];
}
export function compareVersions(next, current) {
  const a = semver(next),
    b = semver(current);
  if (!a || !b) return "Unknown version";
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i],
      y = b[i];
    if (x === y) continue;
    let newer;
    if (!x || !y) newer = i === 3 ? !x : !!x;
    else if (/^\d+$/.test(x)) newer = /^\d+$/.test(y) && BigInt(x) > BigInt(y);
    else newer = /^\d+$/.test(y) || x > y;
    return newer ? "Newer version" : "Older version — downgrade";
  }
  return "Same version";
}
export function comparison(old, source) {
  const a = metadata(old),
    b = metadata(source);
  const result = compareVersions(b.version, a.version);
  return result === "Same version" && a.setup === b.setup && source !== old
    ? result + ", different contents"
    : result;
}
export async function readSetup(file) {
  if (!/\.js$/i.test(file.name)) throw Error("Choose a .js file");
  const code = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
    await file.arrayBuffer(),
  );
  if (!code.trim()) throw Error("Empty Setup");
  const error = checkSketchSyntax({ setup: code });
  if (error) throw Error(error);
  return code;
}
export function exportSetup(code) {
  return exportText(filename(code), code);
}
export async function exportText(suggestedName, text, host = window) {
  let stage = "Save dialog";
  let stream;
  try {
    if (host.hydractrlDesktop?.saveExport) {
      stage = "Native export";
      return await host.hydractrlDesktop.saveExport(suggestedName, text);
    }
    if (!host.showSaveFilePicker) {
      const link = document.createElement("a");
      link.download = suggestedName;
      link.href = URL.createObjectURL(
        new Blob([text], {
          type: suggestedName.endsWith(".js") ? "text/javascript" : "application/json",
        }),
      );
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      return "requested";
    }
    const handle = await host.showSaveFilePicker({ suggestedName });
    stage = "Open for writing";
    stream = await handle.createWritable();
    stage = "Write";
    await stream.write(text);
    stage = "Close";
    await stream.close();
    return "saved";
  } catch (error) {
    if (stage === "Save dialog" && error.name === "AbortError") return "cancelled";
    try {
      await stream?.abort();
    } catch {}
    throw Error(
      stage +
        " failed: " +
        error.message +
        ". Check permissions or file locks and click Export again to retry in a writable folder.",
    );
  }
}
