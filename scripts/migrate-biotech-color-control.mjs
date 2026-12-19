import { readFileSync, writeFileSync } from "node:fs";

const [source, destination] = process.argv.slice(2);
if (!source || !destination) {
  throw new Error("Usage: node scripts/migrate-biotech-color-control.mjs original.js migrated.js");
}
let setup = readFileSync(source, "utf8").replaceAll("\r\n", "\n");

function replace(before, after) {
  const index = setup.indexOf(before);
  if (index < 0 || setup.indexOf(before, index + before.length) >= 0) {
    throw new Error(
      "Expected exactly one matching Biotech 1.20.0 palette helper. Review the Setup before migrating.",
    );
  }
  setup = setup.slice(0, index) + after + setup.slice(index + before.length);
}

const hook = (kind, catalog) => `  var readCustom = typeof hydractrlPalette === "function"
    ? hydractrlPalette(selector, "${kind}", ${catalog})
    : () => null
`;
replace(
  "function phosphorPaletteUniforms(selector) {\n",
  "function phosphorPaletteUniforms(selector) {\n" + hook("phosphor", "phosphorCodex"),
);
replace(
  "active=prepared[phosphorPaletteIndex(selector())]",
  "active=readCustom() ?? prepared[phosphorPaletteIndex(selector())]",
);
const spectrum = `[
        [0, 0, 0],
        hsvToRGB(h,       0.85, 0.25),
        hsvToRGB(h + 1/3, 0.60, 0.50),
        hsvToRGB(h + 2/3, 0.30, 0.80),
        hsvToRGB(h + 5/6, 0.15, 1.00)
      ]`;
replace(
  "function prismaticPaletteUniforms(selector, spectrumPeriod = 64, clockGetter = () => beatPosition()) {\n",
  `function prismaticSpectrumStops(h) {
  return ${spectrum}
}

function prismaticPaletteUniforms(selector, spectrumPeriod = 64, clockGetter = () => beatPosition()) {
  var spectrumSwatch = prismaticSpectrumStops(0).map(rgb => '#' +
    rgb.map(channel => Math.round(channel * 255).toString(16).padStart(2, '0')).join(''))
` +
    hook(
      "prismatic",
      "prismaticCodex.map(([name, colors]) => [name, colors ?? spectrumSwatch, colors === null])",
    ),
);
replace(
  "active = prismaticCodex[index][1] === null ? " + spectrum + " : prepared[index]",
  "active = readCustom() ?? (prismaticCodex[index][1] === null ? prismaticSpectrumStops(h) : prepared[index])",
);

writeFileSync(destination, setup, { flag: "wx" });
