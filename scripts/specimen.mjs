import { readFileSync, writeFileSync } from "node:fs";
const source = readFileSync("docs/Specimen-01.sketch.txt", "utf8").replaceAll("\r\n", "\n");
const presets = ["Tidal", "Bloom", "Echo"].map((name, i) => ({
  id: "iris-preset-" + i,
  name,
  values: { zoom: [1.1, 1.6, 2.2][i], memory: [0.5, 0.8, 0.94][i] },
}));
const slots = ["Iris", "Halo"].map((name, slotIndex) => ({
  slotIndex,
  id: "study-" + slotIndex,
  code: btoa(encodeURIComponent(source.replace("// Iris", "// " + name))),
  metadata: {
    name,
    biotech: { instrument: "iris", overrides: slotIndex ? { zoom: 2.4 } : {} },
    presets: slotIndex ? [] : presets,
  },
}));
const banks = Array.from({ length: 4 }, (_, bankIndex) => ({
  bankIndex,
  id: "specimen-bank-" + bankIndex,
  metadata: {},
  slots: [],
}));
Object.assign(banks[0], {
  slots,
  metadata: {
    name: "Specimen 01",
    biotech: {
      library: "specimen-01",
      version: 1,
      instruments: { iris: { zoom: 1.8, damping: 0.65 } },
    },
  },
});
writeFileSync(
  "docs/Specimen-01.json",
  JSON.stringify(
    {
      version: 2,
      exportDate: "2026-12-27T00:00:00Z",
      metadata: { name: "Disposable study" },
      banks,
    },
    null,
    2,
  ) + "\n",
);
