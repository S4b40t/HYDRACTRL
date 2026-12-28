import { registerLibrary } from "./adapters.js";
const template = { damping: 0.65, zoom: 1.5 };
export function validateSpecimen(meta) {
  const base = meta.bank.biotech.instruments[meta.instrument];
  if (!base) throw Error("Specimen 01: missing instrument");
  for (const layer of [base, meta.scene.biotech.overrides ?? {}]) {
    const { damping, zoom } = { ...template, ...layer };
    if (
      !Number.isFinite(damping) ||
      damping < 0.05 ||
      damping > 2 ||
      !Number.isFinite(zoom) ||
      zoom < 0.25 ||
      zoom > 4
    )
      throw Error("Specimen 01: damping 0.05–2, zoom 0.25–4");
  }
}
registerLibrary("specimen-01", { template, validate: validateSpecimen });
