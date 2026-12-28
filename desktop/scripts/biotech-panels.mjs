import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron } from "playwright-core";
const out = resolve(process.argv[2] || "panel-evidence");
mkdirSync(out, { recursive: true });
const profile = mkdtempSync(join(tmpdir(), "biotech-panel-"));
const launch = () =>
  _electron.launch({
    executablePath: resolve("node_modules/electron/dist/electron.exe"),
    args: ["--user-data-dir=" + profile, resolve(".")],
  });
let app = await launch();
try {
  let w = await app.firstWindow();
  w.setDefaultTimeout(12000);
  const ready = () => w.waitForFunction(() => window.slotsPanel && window.hydractrl?.plugins);
  await ready();
  const fixture = JSON.parse(readFileSync("../docs/Specimen-01.json", "utf8"));
  const seed = async () => {
    await w.evaluate(
      (data) => localStorage.setItem("hydractrl-collection-v2", JSON.stringify(data)),
      fixture,
    );
    await w.reload();
    await ready();
  };
  await seed();
  await w.evaluate(() =>
    hydractrlDesktop.updateSettings({ output: { width: 1280, height: 720, frameRate: 60 } }),
  );
  await w.evaluate(() => hydractrlDesktop.startOutput());
  await w.waitForFunction(async () => (await hydractrlDesktop.getState()).output.fps > 0);
  const load = () => w.evaluate(() => slotsPanel.loadSlot(0, true, 0));
  await load();
  await w.evaluate(() => window.hideInfoPanel?.());
  const click = (root, text) => root.getByText(text, { exact: true }).first().click();
  const open = (text) => click(w.locator(".editor-footer-left"), text);
  let mod = w.locator(".mod-panel"),
    pres = w.locator(".bt-presets");
  const target = (panel, t) => panel.locator(".targets button").filter({ hasText: t }).click();
  const wait = (p, s, t) =>
    p.waitForFunction(([s, t]) => document.querySelector(s)?.textContent.includes(t), [s, t]);
  const image = async (label) =>
    w
      .evaluate(() => hydractrlDesktop.getState())
      .then((s) => {
        console.log(label, s.output.fps);
        assert(s.output.fps > 0);
      });
  console.log(
    await w.evaluate(() => [
      innerWidth,
      innerHeight,
      document.querySelector(".editor-footer-left").getBoundingClientRect().toJSON(),
    ]),
  );
  await open("Presets");
  await open("MOD");
  await wait(w, ".mod-panel h2", "Position");
  await click(mod, "Disable");
  await wait(w, ".mod-panel pre", "Disabled");
  assert.match(await mod.locator("header").innerText(), /Unsaved/);
  await click(mod, "Reset to Saved");
  await wait(w, ".mod-panel pre", "2 active");
  assert.doesNotMatch(await mod.locator("header").innerText(), /Unsaved/);
  await target(mod, "Density");
  await wait(w, ".mod-panel header", "Density MOD");
  await target(mod, "Memory");
  await click(mod, "Create modulation");
  await click(mod, "Enable");
  await mod.locator(".fields + div select").selectOption("Scene");
  assert.match(await mod.locator("header").innerText(), /Memory → Scene/);
  assert.doesNotMatch(await pres.locator("strong").innerText(), /\*/);
  await mod.locator(".fields + div select").selectOption("Preset");
  await click(mod, "Save");
  assert.match(await mod.locator("output").innerText(), /authored preset/);
  assert.match(await mod.locator("header").innerText(), /Unsaved/);
  await mod.locator(".fields + div select").selectOption("Scene");
  await click(mod, "Save");
  assert.doesNotMatch(await mod.locator("header").innerText(), /Unsaved/);
  await click(mod, "Disable");
  await click(mod, "Reset to Saved");
  await wait(w, ".mod-panel pre", "3 active");
  await load();
  await w.waitForTimeout(650);
  await target(mod, "Memory");
  await wait(w, ".mod-panel pre", "3 active");
  await target(mod, "Position");
  await click(mod, "Bypass");
  assert.doesNotMatch(await mod.locator("header").innerText(), /Unsaved/);
  await click(mod, "Bypass");
  await click(pres, "Tidal");
  await pres.locator("footer button").click();
  await wait(w, ".bt-presets strong", "Tidal");
  await click(pres, "Bloom");
  assert.match(await pres.locator("strong").innerText(), /Tidal/);
  await w.waitForTimeout(1400);
  await pres.screenshot({ path: join(out, "embedded.png") });
  await w.screenshot({ path: join(out, "both.png") });
  for (const [handle, delta] of [
    [pres.locator("header b"), -88],
    [mod.locator("header strong"), -34],
  ]) {
    const start = await handle.boundingBox();
    await w.mouse.move(start.x + 6, start.y + 6);
    await w.mouse.down();
    await w.mouse.move(start.x + 6 + delta, start.y + 6, { steps: 6 });
    await w.mouse.up();
    assert(Math.abs((await handle.boundingBox()).x - start.x - delta) < 2);
  }
  const mainWindow = await app.browserWindow(w);
  await mainWindow.evaluate((win) => {
    win.unmaximize();
    win.setContentSize(1024, 620);
  });
  await w.waitForTimeout(450);
  for (const panel of [pres, mod]) {
    const bounds = await panel.boundingBox();
    const [width, height] = await w.evaluate(() => [innerWidth, innerHeight]);
    assert(
      bounds.x >= 0 &&
        bounds.y >= 0 &&
        bounds.x + bounds.width <= width + 1 &&
        bounds.y + bounds.height <= height + 1,
    );
  }
  console.log("small viewport", await w.evaluate(() => [innerWidth, innerHeight]));
  await mainWindow.evaluate((win) => win.setContentSize(1424, 835));
  await w.waitForTimeout(500);
  const detach = async (root) => {
    const promise = app.waitForEvent("window", { timeout: 8000 });
    await click(root, "Detach");
    const p = await promise;
    p.setDefaultTimeout(8000);
    await p.waitForSelector(".floating");
    return p;
  };
  const resize = (p, width, height) =>
    app.evaluate(
      ({ BrowserWindow }, [title, width, height]) =>
        BrowserWindow.getAllWindows()
          .find((win) => win.getTitle() === title)
          .setContentSize(width, height),
      [p, width, height],
    );
  for (let i = 0; i < 2; i++) {
    const mp = await detach(mod),
      pp = await detach(pres);
    await resize("HYDRACTRL · MOD", 405, 500);
    await resize("HYDRACTRL · Presets", 464, 590);
    await pp.waitForTimeout(400);
    if (i === 0) await pp.screenshot({ path: join(out, "detached.png") });
    await resize("HYDRACTRL · Presets", 340, 330);
    await pp.waitForTimeout(400);
    await click(pp, "Echo");
    await pp.locator("footer button").click();
    await wait(pp, ".bt-presets strong", "Echo");
    if (i === 0) {
      await click(pp, "Dock");
      await click(mp, "Dock");
    } else {
      await pp.close();
      await mp.close();
    }
    await pres.waitFor();
    await mod.waitFor();
    assert.equal(await pres.locator("article button").count(), 4);
    await image("dock " + i);
  }
  await click(pres, "Manage presets");
  w.on("dialog", (dialog) => dialog.accept());
  await click(pres, "Delete");
  await wait(w, ".bt-presets strong", "Unsaved values");
  assert.equal(await pres.locator("article i").filter({ hasText: "LIVE" }).count(), 0);
  await app.close();
  app = await launch();
  w = await app.firstWindow();
  w.setDefaultTimeout(15000);
  await ready();
  mod = w.locator(".mod-panel");
  pres = w.locator(".bt-presets");
  await w.evaluate(() => hydractrlDesktop.startOutput());
  await w.waitForFunction(async () => (await hydractrlDesktop.getState()).output.fps > 0);
  await load();
  await open("MOD");
  await target(mod, "Memory");
  await wait(w, ".mod-panel pre", "3 active");
  console.log("Memory survived process restart");
  const list = fixture.banks[0].slots[0].metadata.presets;
  for (let i = 0; i < 36; i++)
    list.push({ id: "long" + i, name: "Very long name ".repeat(4) + i, values: { zoom: 1.2 } });
  await seed();
  await load();
  await open("Presets");
  assert.equal(await pres.locator("article button").count(), 40);
  await pres.locator("article button").last().click();
  assert.match(await pres.locator("footer button").innerText(), /35/);
  await pres.locator("footer button").click();
  await wait(w, ".bt-presets strong", "35");
  await image("long list");
  await w.evaluate(() => slotsPanel.loadSlot(1, true, 0));
  await wait(w, ".bt-presets small", "Halo");
  assert.equal(await pres.locator("article button").count(), 1);
  await w.evaluate(() => {
    const open = window.open;
    window.open = () => null;
    document.querySelector(".bt-presets header button").click();
    window.open = open;
  });
  await wait(w, ".bt-presets output", "Popup blocked");
  console.log("PASS panels");
} finally {
  await app.close();
}
