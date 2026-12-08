/** Run against a built HYDRACTRL app. Optionally set HYDRACTRL_SCREENSHOTS to a directory. */
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright-core";

const url = process.env.HYDRACTRL_URL || "http://127.0.0.1:3000";
const screenshots = process.env.HYDRACTRL_SCREENSHOTS;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: [
    "--enable-unsafe-swiftshader",
    "--use-angle=swiftshader",
    "--disable-background-timer-throttling",
  ],
});

try {
  if (screenshots) await mkdir(screenshots, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  context.setDefaultTimeout(12_000);
  await context.addInitScript(() => {
    const device = {
      id: "test",
      name: "Performance controller",
      state: "connected",
      type: "input",
    };
    Object.defineProperty(navigator, "requestMIDIAccess", {
      value: async () => ({ inputs: new Map([[device.id, device]]) }),
    });
    window.sendPerformanceMidi = (bytes) =>
      device.onmidimessage?.({ data: Uint8Array.from(bytes) });
    if (localStorage.getItem("performance-interface-fixtures")) return;
    const store = (bank, slot, title, name, tag, controls = "") => {
      localStorage.setItem(
        `hydractrl-slot-bank-${bank}-slot-${slot}`,
        `\ufeff\r\n  // ${title}\r\n\r\n  // ${name}\r\n` +
          `globalThis.sceneRecall = ${JSON.stringify(tag)};\n` +
          "globalThis.sceneRecallCount = (globalThis.sceneRecallCount ?? 0) + 1;\n" +
          controls +
          "solid(0.25, 0.10, 0.45).out();",
      );
    };
    store(0, 0, "PRISM STUDIES", "Opening Field", "opening");
    store(0, 4, "PRISM STUDIES", "Low Orbit", "orbit");
    store(1, 1, "AFTERIMAGES", "Chromatic Fold", "fold");
    store(1, 6, "AFTERIMAGES", "Slow Interference", "interference");
    store(
      1,
      14,
      "AFTERIMAGES",
      "Signal Bloom",
      "bloom",
      'for (const name of ["Luminosity Ceiling", "Tint", "Definition", "Audio Reactivity", "Primary Intervention", "Drift"]) midiParam(name, { min: 0, max: 1, default: 0.5 });',
    );
    const canvas = document.createElement("canvas");
    canvas.width = 96;
    canvas.height = 54;
    const ctx = canvas.getContext("2d");
    const gradient = ctx.createLinearGradient(0, 0, 96, 54);
    gradient.addColorStop(0, "#301259");
    gradient.addColorStop(0.65, "#bb5072");
    gradient.addColorStop(1, "#ffd879");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 96, 54);
    localStorage.setItem("hydractrl-slot-bank-1-slot-1-thumbnail", canvas.toDataURL("image/jpeg"));
    localStorage.setItem("hydractrl-slot-bank-1-slot-14-thumbnail", canvas.toDataURL("image/jpeg"));
    localStorage.setItem("hydractrl-bank-scene-confirmation-delay", "3");
    localStorage.setItem("hydractrl-theme", "neon-eighties");
    localStorage.setItem("hydractrl-panel-opacity", "75");
    localStorage.setItem("performance-interface-fixtures", "1");
  });
  const page = await context.newPage();
  page.on("dialog", (dialog) => dialog.accept());
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const ready = () =>
    page.waitForFunction(() => window.midiManager?.isConnected() && window.hydractrl);
  const recall = (tag) => page.waitForFunction((value) => window.sceneRecall === value, tag);
  const send = (bytes) => page.evaluate((message) => window.sendPerformanceMidi(message), bytes);

  await page.goto(`${url}/app`);
  await ready();
  await recall("opening");
  const about = page.getByRole("button", { name: "System details" });
  await about.click();
  assert.equal(await about.getAttribute("aria-expanded"), "true");
  assert.equal(await page.getByRole("button", { name: "Show XY Pad" }).isVisible(), true);
  assert.equal(await page.locator(".stats-panel .stats-theme").count(), 0);
  if (screenshots)
    await page.locator(".stats-panel").screenshot({ path: join(screenshots, "system.png") });

  async function openSettings() {
    const opening = page.waitForEvent("popup");
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const window = await opening;
    await window.setViewportSize({ width: 710, height: 740 });
    await window.locator("#settings-categories").waitFor();
    return window;
  }

  let settings = await openSettings();
  assert.equal(
    await settings.locator(".theme-swatch[data-theme=neon-eighties]").getAttribute("aria-pressed"),
    "true",
  );
  assert.equal(await settings.locator(".stats-theme input[type=range]").inputValue(), "75");
  const category = (name) =>
    settings.locator("#settings-categories").getByRole("button", { name, exact: true });
  await category("Editor").click();
  const signature = settings.getByRole("checkbox", { name: "Signature Assist" });
  assert.equal(await signature.isChecked(), true);
  await signature.uncheck();
  assert.equal(
    await page.evaluate(() => localStorage.getItem("hydractrl-signature-assist")),
    "false",
  );
  await signature.check();
  const autoRun = settings.getByRole("checkbox", { name: "Auto Run after typing stops" });
  await autoRun.check();
  assert.equal(await page.locator("#auto-run-checkbox").isChecked(), true);
  await autoRun.uncheck();

  await page.evaluate(() => {
    const manager = window.midiManager;
    manager.assignNavigation("slot", { type: "cc", channel: 0, number: 21 });
    manager.assignNavigation("bank", { type: "cc", channel: 0, number: 22 });
    manager.assignNavigation("confirm", { type: "note", channel: 0, number: 81 });
  });

  await category("Navigation").click();
  const mode = () => settings.locator("#bank-scene-confirmation-mode");
  const delay = () => settings.locator("#bank-scene-confirmation-delay");
  const detach = () => settings.locator("#detach-bank-scene-navigation");
  assert.equal(await mode().inputValue(), "automatic");
  assert.equal(await delay().inputValue(), "3");
  await send([0xb0, 21, 35]);
  await page.locator(".pending-slot-indicator").waitFor();
  await mode().selectOption("manual");
  assert.equal(await delay().isDisabled(), true);

  const openNavigation = async () => {
    const opening = page.waitForEvent("popup");
    await detach().check();
    const preselector = await opening;
    await preselector.setViewportSize({ width: 420, height: 620 });
    await preselector.locator("#scenes button").first().waitFor();
    return preselector;
  };

  let preselector = await openNavigation();
  assert.equal(await preselector.locator("#scenes button").count(), 16);
  await preselector.getByRole("button", { name: "Bank 2", exact: true }).click();
  assert.equal(await preselector.locator("h1").textContent(), "AFTERIMAGES");
  assert.equal(
    await preselector.locator("#active").textContent(),
    "Active · PRISM STUDIES · Opening Field (#1)",
  );
  assert.equal(await preselector.locator("#scenes .active").count(), 0);
  assert.equal(await preselector.locator("#scenes .pending").count(), 0);
  assert.equal(
    await preselector
      .locator("#scenes button")
      .nth(1)
      .locator("img")
      .evaluate((img) => img.complete && img.naturalWidth > 0),
    true,
  );
  assert.equal(await preselector.locator("#scenes button").nth(2).locator("img").isHidden(), true);
  assert.match(await preselector.locator("#scenes button").nth(2).innerText(), /Scene 3/);
  await preselector.getByRole("button", { name: /Chromatic Fold/ }).click();
  await send([0xb0, 21, 117]);
  await preselector.locator("#scenes .pending").getByText("Signal Bloom").waitFor();
  assert.equal(await preselector.locator("#scenes").evaluate((list) => list.scrollTop > 0), true);
  if (screenshots) {
    await preselector.screenshot({ path: join(screenshots, "scene-preselector.png") });
    await settings.screenshot({ path: join(screenshots, "settings-navigation.png") });
  }

  await new Promise((resolve) => setTimeout(resolve, 3200));
  assert.equal(await page.evaluate(() => window.sceneRecall), "opening");
  await mode().selectOption("automatic");
  await delay().selectOption("1");
  await new Promise((resolve) => setTimeout(resolve, 1150));
  assert.equal(await page.evaluate(() => window.sceneRecall), "opening");
  await mode().selectOption("manual");
  const before = await page.evaluate(() => window.sceneRecallCount);
  await preselector
    .getByRole("button", { name: "Confirm scene", exact: true })
    .evaluate((button) => {
      button.click();
      window.opener.sendPerformanceMidi([0x90, 81, 110]);
      button.click();
    });
  await send([0x80, 81, 0]);
  await recall("bloom");
  assert.equal(await page.evaluate(() => window.sceneRecallCount), before + 1);
  await preselector.locator("#scenes .active").getByText("Signal Bloom").waitFor();

  await category("MIDI").click();
  await settings.getByRole("tab", { name: "Parameters" }).click();
  assert.match(
    await settings.locator("#midi-parameters > p").textContent(),
    /Bank 2.+AFTERIMAGES.+Scene 15.+Signal Bloom/,
  );
  for (const name of [
    "Photometry",
    "Chromatics",
    "Optics",
    "Musical Expression",
    "Articulation",
    "Scene-specific",
  ]) {
    await settings.getByRole("heading", { name, exact: true }).waitFor();
  }
  const tint = settings
    .locator(".midi-mapping")
    .filter({ has: settings.getByText("Tint", { exact: true }).and(settings.locator("strong")) });
  await tint.getByRole("button", { name: "Learn" }).click();
  await send([0xb2, 45, 63]);
  await tint.getByText("Ch 3 · CC 45").waitFor();
  assert.equal(await tint.locator("details").getAttribute("open"), null);
  const filter = settings.getByRole("combobox", { name: "Parameter filter" });
  await filter.selectOption("mapped");
  assert.equal(await settings.locator(".midi-mapping:visible").count(), 1);
  assert.equal(await settings.getByRole("heading", { name: "Photometry" }).count(), 0);
  await filter.selectOption("unmapped");
  assert.equal(await tint.count(), 0);
  await filter.selectOption("all");
  if (screenshots)
    await settings.screenshot({ path: join(screenshots, "settings-midi-parameters.png") });
  await tint.getByRole("button", { name: "Clear" }).click();
  await tint.getByText("Unassigned").waitFor();
  await tint.getByRole("button", { name: "Learn" }).click();
  await category("Navigation").click();
  await send([0xb2, 46, 100]);
  assert.equal(
    await page.evaluate(
      () =>
        window.midiManager.getParameterMappings().find((row) => row.name === "Tint").binding ??
        null,
    ),
    null,
  );

  await page.evaluate(async () => {
    window._editorProxy.dispatch({
      changes: { insert: "// AFTERIMAGES\n// Reframed Signal\nsolid(0, 1, 0).out();" },
    });
    await window.slotsPanel.saveToActiveSlot();
  });
  await preselector.locator("#scenes .active").getByText("Reframed Signal").waitFor();

  await preselector.getByRole("button", { name: "Reattach" }).click();
  await page.locator(".slots-panel").waitFor();
  assert.equal(await detach().isChecked(), false);
  preselector = await openNavigation();
  await preselector.locator("#scenes .active").getByText("Reframed Signal").waitFor();
  const chooser = page.waitForEvent("filechooser");
  await page.evaluate(() => window.slotsPanel.importSlots());
  await (await chooser).setFiles({
    name: "navigation-test-bank.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        version: 1,
        banks: [
          {
            bankIndex: 1,
            slots: [
              {
                slotIndex: 14,
                code: Buffer.from(
                  "// AFTERIMAGES\n// Imported Signal\nsolid(1, 0, 0).out();",
                ).toString("base64"),
              },
            ],
          },
        ],
      }),
    ),
  });
  await preselector.getByRole("button", { name: "Bank 2", exact: true }).click();
  await preselector.getByText("Imported Signal", { exact: true }).waitFor();
  await preselector.close();
  await page.locator(".slots-panel").waitFor();
  assert.equal(await detach().isChecked(), false);

  await page.evaluate(async () => {
    await window.slotsPanel.switchBank(1, 14);
    void window.slotsPanel.clearAllSlots();
  });
  await page.getByRole("button", { name: /Clear scene 2/ }).click();
  preselector = await openNavigation();
  assert.equal(await preselector.locator("h1").textContent(), "Bank 2");
  assert.equal(await preselector.locator("#scenes button").nth(14).locator("img").isHidden(), true);
  await preselector.close();
  await settings.close();
  await page.reload();
  await ready();
  settings = await openSettings();
  await category("Navigation").click();
  assert.equal(await mode().inputValue(), "manual");
  assert.equal(await delay().inputValue(), "1");
  assert.deepEqual(errors, []);
  console.log("Performance interface browser smoke passed");
} finally {
  await browser.close();
}
