#!/usr/bin/env node
/**
 * End-to-end smoke test of the desktop app, driven through the main process's
 * own inspector, so no browser-automation dependency is needed. It launches
 * the app, waits for the server and the interface, exercises the output
 * controls, media files dropped on the editor, the settings window, settings
 * persistence and menu sync, then quits and verifies the server was stopped.
 *
 * Usage:
 *   node scripts/smoke.mjs                     packaged directory build (dist/<platform>-unpacked)
 *   node scripts/smoke.mjs --dev               development mode (electron .)
 *   node scripts/smoke.mjs --executable <app>  a specific executable
 *   --software-gl      use SwiftShader (headless Linux CI without a GPU)
 *   --no-gpu           start without the GPU, for machines where not even
 *                      SwiftShader runs (the Intel macOS runners): check
 *                      everything but the interface's own start, which needs
 *                      WebGL
 *   --optional-output  report a Syphon or Spout output that doesn't start as a
 *                      warning, not a failure (hosted CI runners have no GPU)
 *   Set HYDRACTRL_LINK_TEST_PEER to run Link checks with the real SDK peer.
 *
 * On Linux without a display, run under `xvfb-run -a`. Exits 1 on any failure.
 */
import { spawn } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { linkHelperPid, runLinkSmoke } from "./link-smoke.mjs";

const desktopDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// A 1×1 PNG, for the media checks
const PIXEL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const results = [];
let failures = 0;
let warnings = 0;
function check(name, ok, detail = "", { optional = false } = {}) {
  const verdict = ok ? "PASS" : optional ? "WARN" : "FAIL";
  results.push(`${verdict} ${name}${detail ? ` (${detail})` : ""}`);
  console.log(results.at(-1));
  if (ok) return;
  if (optional) warnings += 1;
  else failures += 1;
}

function findPackagedExecutable() {
  const dist = join(desktopDir, "dist");
  if (!existsSync(dist)) return null;
  const entries = readdirSync(dist);
  if (process.platform === "darwin") {
    const macDir = entries.find((e) => e.startsWith("mac"));
    return macDir ? join(dist, macDir, "HYDRACTRL.app", "Contents", "MacOS", "HYDRACTRL") : null;
  }
  if (process.platform === "win32") {
    return join(dist, "win-unpacked", "HYDRACTRL.exe");
  }
  return join(dist, "linux-unpacked", "hydractrl-desktop");
}

function resolveLaunch() {
  const dev = flag("--dev");
  const custom = option("--executable");
  if (custom) return { executable: resolve(custom), appArgs: [], mode: "custom" };
  if (dev) {
    const electronPath = join(desktopDir, "node_modules", "electron", "path.txt");
    const binary = join(
      desktopDir,
      "node_modules",
      "electron",
      "dist",
      readFileSync(electronPath, "utf8").trim(),
    );
    return { executable: binary, appArgs: ["."], mode: "dev" };
  }
  const packaged = findPackagedExecutable();
  return { executable: packaged, appArgs: [], mode: "packaged" };
}

async function main() {
  if (typeof WebSocket === "undefined") {
    console.error("smoke: needs Node.js 22 or later (for its built-in WebSocket)");
    process.exit(1);
  }
  const launch = resolveLaunch();
  if (!launch.executable || !existsSync(launch.executable)) {
    console.error(
      `smoke: executable not found (${launch.executable}). Build with "bun run pack" or pass --dev.`,
    );
    process.exit(1);
  }
  const userData = mkdtempSync(join(tmpdir(), "hydractrl-smoke-"));
  // Files to drop, and a second media folder, outside the app's data folder
  const mediaFiles = mkdtempSync(join(tmpdir(), "hydractrl-smoke-files-"));
  const chromiumFlags = ["--no-sandbox", `--user-data-dir=${userData}`, "--inspect=0"];
  if (flag("--portable-fixture")) {
    if (launch.mode !== "custom" || existsSync(resolve(launch.executable, "../portable-data")))
      throw Error("Requires pristine staged Portable");
    chromiumFlags.splice(1, 1);
  }
  const noGpu = flag("--no-gpu");
  if (noGpu) chromiumFlags.push("--disable-gpu");
  else if (flag("--software-gl")) {
    chromiumFlags.push(
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--ignore-gpu-blocklist",
    );
  }
  const spawnArgs =
    launch.mode === "dev"
      ? [...chromiumFlags, ...launch.appArgs]
      : [...chromiumFlags, ...launch.appArgs];
  console.log(`smoke: launching ${launch.mode} build: ${launch.executable}`);
  const child = spawn(launch.executable, spawnArgs, {
    cwd: desktopDir,
    env: { ...process.env, XDG_CONFIG_HOME: join(userData, "xdg"), ELECTRON_ENABLE_LOGGING: "0" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  let wsUrl = null;
  const onData = (data) => {
    const text = String(data);
    output += text;
    const match = text.match(/ws:\/\/127\.0\.0\.1:\d+\/[0-9a-f-]+/);
    if (match && !wsUrl) wsUrl = match[0];
  };
  child.stdout.on("data", onData);
  child.stderr.on("data", onData);
  let exited = false;
  const exitPromise = new Promise((resolve) =>
    child.on("exit", (code) => {
      exited = true;
      resolve(code);
    }),
  );

  const printOutputTail = () => {
    if (output)
      console.log(`--- app output (tail) ---\n${output.split("\n").slice(-30).join("\n")}`);
    const logFile = join(userData, "logs", "hydractrl-desktop.log");
    if (existsSync(logFile)) {
      const log = readFileSync(logFile, "utf8").trim().split("\n").slice(-20).join("\n");
      console.log(`--- app log (tail) ---\n${log}`);
    }
  };
  const deadline = setTimeout(() => {
    check("finished within 4 minutes", false);
    printOutputTail();
    finish();
  }, 240000);

  async function finish() {
    clearTimeout(deadline);
    if (!exited) {
      child.kill();
      await Promise.race([exitPromise, sleep(5000)]);
      if (!exited) child.kill("SIGKILL");
    }
    rmSync(userData, { recursive: true, force: true });
    rmSync(mediaFiles, { recursive: true, force: true });
    const passed = results.length - failures - warnings;
    const warned = warnings > 0 ? `, ${warnings} optional check(s) failed` : "";
    console.log(`\nsmoke: ${passed}/${results.length} checks passed${warned}`);
    process.exit(failures > 0 ? 1 : 0);
  }

  try {
    for (let i = 0; i < 150 && !wsUrl && !exited; i++) await sleep(200);
    check("main process inspector reachable", Boolean(wsUrl));
    if (!wsUrl) throw new Error(`no inspector url in output:\n${output.slice(-800)}`);

    const ws = new WebSocket(wsUrl);
    await new Promise((resolveOpen, rejectOpen) => {
      ws.onopen = resolveOpen;
      ws.onerror = () => rejectOpen(new Error("inspector connection failed"));
    });
    let nextId = 1;
    const pending = new Map();
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.id && pending.has(message.id)) {
        pending.get(message.id)(message);
        pending.delete(message.id);
      }
    };
    const send = (method, params) =>
      new Promise((resolveSend, rejectSend) => {
        const id = nextId++;
        const timer = setTimeout(() => {
          pending.delete(id);
          rejectSend(new Error(`inspector timeout: ${method}`));
        }, 20000);
        pending.set(id, (message) => {
          clearTimeout(timer);
          resolveSend(message);
        });
        ws.send(JSON.stringify({ id, method, params }));
      });
    await send("Runtime.enable");

    /** Run an async snippet in the main process with electron's app, BrowserWindow and Menu in scope. */
    const inMain = async (body) => {
      const expression = `(async () => { const electron = typeof require === "function" ? require("electron") : process.mainModule.require("electron"); const { app, BrowserWindow, Menu } = electron; ${body} })()`;
      const response = await send("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      const details = response.result?.exceptionDetails;
      if (details)
        throw new Error(details.exception?.description || details.text || "evaluate failed");
      return response.result?.result?.value;
    };
    const windowTitles = () =>
      inMain("return BrowserWindow.getAllWindows().map((w) => w.getTitle());");
    // The interface's window is the first one the app opens. On macOS and
    // Windows the output renders in an offscreen window of its own, which
    // can come first in getAllWindows().
    const MAIN_WINDOW =
      "BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed() && !w.webContents.isDestroyed() && !w.webContents.isOffscreen()).sort((a, b) => a.id - b.id)[0]";
    const SETTINGS_WINDOW =
      'BrowserWindow.getAllWindows().find((w) => w.getTitle() === "HYDRACTRL Settings")';
    const OUTPUT_WINDOW =
      'BrowserWindow.getAllWindows().find((w) => (!w.isDestroyed() && !w.webContents.isDestroyed() && w.webContents.isOffscreen())&&!w.webContents.getURL().includes("outputId=b"))';
    const inWindow = (finder, name, code) =>
      inMain(
        `const w = ${finder}; if (!w) throw new Error("no ${name} window"); return w.webContents.executeJavaScript(${JSON.stringify(code)});`,
      );
    const inMainWindow = (code) => inWindow(MAIN_WINDOW, "main", code);
    const inSettings = (code) => inWindow(SETTINGS_WINDOW, "settings", code);
    const inOutput = (code) => inWindow(OUTPUT_WINDOW, "output", code);
    const mirrorStatus = () =>
      inMainWindow('window.hydractrl.plugins.getApi("desktop-mirror")?.getStatus() ?? null');
    /** Put a sketch in the editor and press Run, the way a person would. */
    const runInEditor = (code) =>
      inMainWindow(`(() => {
        const editor = window._editorProxy;
        editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: ${JSON.stringify(code)} } });
        document.getElementById("run-btn").click();
        return true;
      })()`);
    const outputSketch = () =>
      inOutput("(window.hydractrlOutput && window.hydractrlOutput.lastSketch()?.main) || null");
    const getState = () => inMainWindow("window.hydractrlDesktop.getState()");
    /** Drop files at a point of a window, the way the OS does, through the DevTools protocol. */
    const dropFiles = (finder, files, point) =>
      inMain(`
        const w = ${finder};
        const debug = w.webContents.debugger;
        if (!debug.isAttached()) debug.attach("1.3");
        const data = { items: [], files: ${JSON.stringify(files)}, dragOperationsMask: 1 };
        try {
          for (const type of ["dragEnter", "dragOver", "drop"]) {
            await debug.sendCommand("Input.dispatchDragEvent", { type, x: ${point.x}, y: ${point.y}, data });
          }
        } finally {
          debug.detach();
        }
        return true;`);
    /** Status and body of a file the server serves. */
    const fetchMedia = async (path, headers = {}) => {
      const response = await fetch(`${(await getState()).server.url}${path}`, { headers });
      return {
        status: response.status,
        type: response.headers.get("content-type"),
        bytes: Buffer.from(await response.arrayBuffer()),
      };
    };

    // Startup: loading screen, then the interface from the local server. The
    // inspector answers while Node is still starting, before require exists,
    // so the first polls may fail.
    let firstUrl = "";
    for (let i = 0; i < 80 && !firstUrl && !exited; i++) {
      firstUrl = await inMain(
        `const w = ${MAIN_WINDOW}; return w ? w.webContents.getURL() : "";`,
      ).catch(() => "");
      if (!firstUrl) await sleep(250);
    }
    check(
      "first page is the loading screen or the interface",
      /loading\.html|127\.0\.0\.1/.test(String(firstUrl)),
      String(firstUrl),
    );
    // Without a GPU the interface can't start hydra, so only wait for the page
    // and the desktop bridge
    const readyProbe = noGpu
      ? 'typeof window.hydractrlDesktop === "object"'
      : "Boolean(window.hydractrl && window.hydractrl.plugins)";
    let ready = false;
    for (let i = 0; i < 360 && !ready && !exited; i++) {
      ready = await inMain(
        `const w = ${MAIN_WINDOW}; if (!w || !w.webContents.getURL().startsWith("http://127.0.0.1:")) return false; return w.webContents.executeJavaScript(${JSON.stringify(readyProbe)}).catch(() => false);`,
      ).catch(() => false);
      if (!ready) await sleep(250);
    }
    check(
      noGpu
        ? "interface page loaded from the local server"
        : "interface loaded from the local server",
      ready,
      exited ? "the app exited" : "",
    );
    if (!ready) throw new Error("interface did not load");
    await sleep(1000);

    if (flag("--biotech") && !noGpu) {
      const fixture = readFileSync(join(desktopDir, "../docs/Specimen-01.json"), "utf8");
      await inMainWindow(
        'localStorage.setItem("hydractrl-collection-v2",' + JSON.stringify(fixture) + ");true",
      );
      await inMain("const w=" + MAIN_WINDOW + ";w.reload();return true");
      await sleep(1200);
      for (let n = 0; n < 100 && !(await inMainWindow(readyProbe).catch(() => false)); n++)
        await sleep(200);
    }
    const state = await getState();
    check(
      "server ready",
      state.server.status === "ready" && Boolean(state.server.url),
      JSON.stringify(state.server),
    );
    check(
      "app mode reported",
      state.app.packaged === (launch.mode !== "dev"),
      `packaged=${state.app.packaged}`,
    );
    const expectAvailable = process.platform === "darwin" || process.platform === "win32";
    check(
      "output availability matches the platform",
      state.output.available === expectAvailable,
      state.output.available ? state.output.protocol : state.output.unavailableReason,
    );
    check(
      "settings are the defaults",
      state.settings.output.name === state.app.name &&
        state.settings.output.width === (state.app.portable ? 1280 : 1920),
    );

    if (noGpu) {
      console.log("SKIP interface plugins and the OUTPUT block (they need WebGL)");
    } else {
      const plugins = await inMainWindow("window.hydractrl.plugins.list()");
      check(
        "all interface plugins active",
        plugins.every((p) => p.status === "active") &&
          plugins.some((p) => p.id === "desktop-output"),
        plugins
          .filter((p) => p.status !== "active")
          .map((p) => p.id)
          .join(",") || `${plugins.length} plugins`,
      );
      const block = await inMainWindow(
        '(document.querySelector(".desktop-output") || {}).innerText || ""',
      );
      check("OUTPUT block in the stats panel", /OUTPUT/.test(block), block.replace(/\n/g, " | "));
      const mirrorSetup = await inMainWindow(
        '({ receiver: typeof window.hydractrlDesktop.mirror?.start === "function", status: window.hydractrl.plugins.getApi("desktop-mirror")?.getStatus() ?? null })',
      );
      check(
        "the interface can receive the output's frames",
        mirrorSetup.receiver && mirrorSetup.status !== null,
        JSON.stringify(mirrorSetup),
      );
    }

    const outputMenu = await inMain(
      'const menu = Menu.getApplicationMenu().items.find((i) => i.label === "Output"); return menu ? menu.submenu.items.map((i) => ({ label: i.label, enabled: i.enabled })) : null;',
    );
    check(
      "Output menu present",
      Array.isArray(outputMenu) && outputMenu.some((i) => i.label === "Resolution"),
    );
    check(
      "Output toggle enabled state matches availability",
      outputMenu?.[0]?.enabled === expectAvailable,
      JSON.stringify(outputMenu?.[0]),
    );

    if (expectAvailable) {
      if (flag("--biotech"))
        await inMainWindow(
          "hydractrlDesktop.updateSettings({output:{width:1280,height:720,frameRate:60}})",
        );
      const started = await inMainWindow("window.hydractrlDesktop.startOutput()");
      let running = null;
      for (let i = 0; i < 40; i++) {
        running = (await getState()).output;
        if (running.state === "running" && running.fps !== null) break;
        await sleep(250);
      }
      const optional = flag("--optional-output");
      const framesFlow = started && running.state === "running" && running.fps > 0;
      check(
        "output starts and reports fps",
        framesFlow,
        JSON.stringify({ state: running.state, fps: running.fps, error: running.error }),
        { optional },
      );

      // The interface shows the output's own frames instead of rendering
      // again, and runs sketches there
      let mirrored = null;
      if (framesFlow && !noGpu) {
        for (let i = 0; i < 60; i++) {
          mirrored = await mirrorStatus();
          if (mirrored?.active) break;
          await sleep(250);
        }
        check(
          "the interface shows the output's own frames",
          Boolean(mirrored?.active) && (await getState()).output.mirror === true,
          JSON.stringify(mirrored),
          { optional },
        );
      }
      if (mirrored?.active) {
        await runInEditor("osc(7, 0.1, 1.2).out()");
        let ran = null;
        for (let i = 0; i < 40 && ran !== "osc(7, 0.1, 1.2).out()"; i++) {
          await sleep(250);
          ran = await outputSketch();
        }
        check("a run plays on the output", ran === "osc(7, 0.1, 1.2).out()", String(ran));
        await runInEditor("osc(7, 0.1, 1.2).out(");
        await sleep(1500);
        const error = await inMainWindow(
          '(document.querySelector(".error-notification") || {}).innerText || ""',
        );
        check(
          "a broken sketch shows its error and leaves the output playing",
          error.length > 0 && (await outputSketch()) === "osc(7, 0.1, 1.2).out()",
          error.split("\n")[0],
        );
      }
      if (flag("--rebuild") && mirrored?.active) {
        const b =
          'BrowserWindow.getAllWindows().find(w=>(!w.isDestroyed() && !w.webContents.isDestroyed() && w.webContents.isOffscreen())&&w.webContents.getURL().includes("outputId=b"))';
        await inMainWindow(
          "hydractrlDesktop.updateSettings({outputB:{enabled:true,width:1280,height:720,frameRate:60}})",
        );
        await inMainWindow('hydractrlDesktop.startOutput("b")');
        for (let i = 0; i < 60 && !(await getState()).outputB?.fps; i++) await sleep(250);
        await sleep(700);
        if (flag("--spectrum")) {
          await inMainWindow('hydractrlDesktop.openSettings("audio")');
          for (let i = 0; i < 60; i++) {
            if (
              await inSettings('!!document.querySelector(".audio-monitor .profiles")').catch(
                () => false,
              )
            )
              break;
            await sleep(200);
          }
          await inSettings(
            'document.querySelector(".audio-monitor .profiles").value="Shared Spectrum";document.querySelector(".audio-monitor .apply").click();true',
          );
          await sleep(800);
          const probe = "hydractrlOutput.sampleAudioMonitor().analysis.effective";
          const limits =
            "(()=>{const a=hydractrlOutput.sampleAudioMonitor().analysis;return [a.normalization,a.floorDb,a.ceilingDb].join('/')})()";
          for (const [action, expected] of [
            [
              "document.querySelector('.floor').value=-6;document.querySelector('.audio-monitor .apply').click()",
              -54,
            ],
            [
              "document.querySelector('.floor').value=-66;document.querySelector('.audio-monitor .apply').click()",
              -66,
            ],
            ["document.querySelector('.restore').click()", -54],
          ]) {
            await inSettings(action + ";true");
            await sleep(500);
            const readings = [await inOutput(limits), await inWindow(b, "B", limits)];
            check(
              "Both outputs apply dB limits " + expected,
              readings.every((x) => x === "fixedDb/" + expected + "/-12"),
              JSON.stringify(readings),
            );
          }
          if (process.env.HYDRACTRL_SCREENSHOTS) {
            const path = join(process.env.HYDRACTRL_SCREENSHOTS, "audio-settings.png");
            await inSettings(
              "document.querySelector('.floor').focus();document.querySelector('.bounds').scrollIntoView({block:'center'});true",
            );
            await sleep(200);
            await inMain(
              `const w = ${SETTINGS_WINDOW}; const image = await w.webContents.capturePage(); process.mainModule.require("node:fs").writeFileSync(${JSON.stringify(path)}, image.toPNG()); return true;`,
            );
          }
          for (const id of ["b", "a"]) {
            await inMainWindow('hydractrl.performance.focus("' + id + '");true');
            await sleep(350);
            const profiles = [await inOutput(probe), await inWindow(b, "B", probe)];
            check(
              "Shared Spectrum on both outputs with focus " + id,
              profiles.every((p) => p === "Shared Spectrum"),
              JSON.stringify(profiles),
            );
          }
          await inSettings("window.close();true").catch(() => {});
        }
        await inMain(
          'globalThis.savedBox=electron.dialog.showMessageBox;electron.dialog.showMessageBox=async(w,o)=>{if(o.defaultId!==0 || o.cancelId!==0 || !o.message.startsWith("Rebuild Output"))throw Error("Unexpected confirmation");return {response:1}}',
        );
        try {
          for (const id of Array.from({ length: 16 }, (_, i) => (i % 2 ? "b" : "a"))) {
            const target = id === "a" ? OUTPUT_WINDOW : b;
            const sibling = id === "a" ? b : OUTPUT_WINDOW;
            const before = await inMain("return [" + target + ".id," + sibling + ".id]");
            const time = await inWindow(
              sibling,
              "sibling",
              "window.savedFbo=hydractrlOutput.hydra.o[0].fbos[0];hydractrlOutput.hydra.synth.time",
            );
            const start = Date.now();
            const draft = {
              outputId: id,
              sketch: {
                metadata: { outputId: id },
                parameterRun: "test-" + start,
                setup:
                  "window.coldCount=(window.coldCount||0)+1;setFunction({name:'coldProbe',type:'color',inputs:[],glsl:'return _c0 * " +
                  (id === "a" ? "0.5" : "0.9") +
                  ";'})",
                main: flag("--spectrum")
                  ? 'a.setBins(8);if(a.fft.length!==4 || hydractrl.audio.level("Low")!==a.fft[0] || !Number.isFinite(hydractrl.audio.raw("Total"))) throw Error("Shared measurement mismatch");osc().coldProbe().out()'
                  : "osc().coldProbe().out()",
              },
              audio: {
                choice: null,
                ...(flag("--spectrum") ? { analyzer: { profile: "Shared Spectrum" } } : {}),
              },
              live: { values: {} },
            };
            const result = await inMainWindow(
              "hydractrlDesktop.rebuildOutput(" +
                JSON.stringify(draft) +
                ").catch(e=>({message:e.message}))",
            );
            const duration = Date.now() - start;
            if (!result.success) throw Error(JSON.stringify(result));
            const after = await inMain("return [" + target + ".id," + sibling + ".id]");
            const count = await inWindow(target, id, "window.coldCount");
            if (
              flag("--spectrum") &&
              (await inWindow(
                target,
                id,
                "hydractrlOutput.sampleAudioMonitor().analysis.effective",
              )) !== "Shared Spectrum"
            )
              throw Error("Lost analyzer on rebuild");
            const kept = await inWindow(
              sibling,
              "sibling",
              "savedFbo===hydractrlOutput.hydra.o[0].fbos[0]",
            );
            const resources = await inMain(`const w=${target};
              const dbg=w.webContents.debugger;
              dbg.attach();
              try{
                const dom=await dbg.sendCommand("Memory.getDOMCounters");
                const metrics=app.getAppMetrics();
                return {listeners:dom.jsEventListeners,windows:BrowserWindow.getAllWindows().filter(w=>(!w.isDestroyed() && !w.webContents.isDestroyed() && w.webContents.isOffscreen())).length,renderers:metrics.filter(m=>m.type==="Tab").length,gpuProcessKB:metrics.find(m=>m.type==="GPU")?.memory.workingSetSize};
              }finally{dbg.detach()}`);
            const media = await inWindow(
              target,
              id,
              `({audio:hydractrlOutput.hydra.synth.a?.context?.state,tracks:hydractrlOutput.hydra.s.flatMap(s=>s.src?.srcObject?.getTracks()??[]).length,contexts:[...document.querySelectorAll("#hydra-canvas canvas")].filter(canvas=>canvas===hydractrlOutput.hydra.regl._gl.canvas&&!hydractrlOutput.hydra.regl._gl.isContextLost()).length})`,
            );
            const advanced = await inWindow(sibling, "sibling", "hydractrlOutput.hydra.synth.time");
            check(
              "cold " + id,
              result.success &&
                count === 1 &&
                kept &&
                resources.windows === 2 &&
                media.contexts === 1 &&
                before[0] !== after[0] &&
                before[1] === after[1] &&
                advanced > time,
              JSON.stringify({
                before,
                after,
                count,
                duration,
                time,
                advanced,
                result,
                resources,
                media,
              }),
            );
          }
          const setup = (body) =>
            "window.coldCount=(window.coldCount||0)+1;setFunction({name:'coldSource',type:'src',inputs:[],glsl:" +
            JSON.stringify(body) +
            "})";
          const valid = setup("return vec4(_st,0.,1.);");
          const broken = setup("return INVALID_TOKEN;");
          await inMainWindow(`hydractrl.performance.focus("a");
            document.querySelector('[data-tab="main"]').click();
            window.setDraft=text=>window._editorProxy._editor.setCode(text);
            setDraft("coldSource().out()");
            document.querySelector('[data-tab="setup"]').click();
            window.startCold=text=>{setDraft(text);document.querySelector(".setup-tools button:last-child").click()};
            true`);
          for (const [text, expected] of [
            ["(", "Failed"],
            [broken, "Rebuild failed · Run unavailable"],
            [valid, "Running"],
            [
              valid + ";setFunction({name:'unusedBad',type:'src',inputs:[],glsl:'invalid;'})",
              "Running",
            ],
            [valid, "Setup changed"],
          ]) {
            const before = await inMain("return " + OUTPUT_WINDOW + ".id");
            await inMainWindow("startCold(" + JSON.stringify(text) + ");true");
            if (expected === "Setup changed") {
              await inMainWindow("document.getElementById('run-btn').click();true");
              const blocked = await inMainWindow(
                "document.querySelector('.error-notification')?.textContent",
              );
              check(
                "ordinary Run blocked while rebuilding",
                blocked?.includes("rebuilding"),
                blocked,
              );
            }
            if (expected === "Setup changed")
              await inMainWindow(
                "setDraft(" +
                  JSON.stringify(valid + " // newer") +
                  ");hydractrl.performance.focus('b');true",
              );
            let report;
            for (let i = 0; i < 150; i++) {
              await sleep(100);
              report = await inMainWindow(
                `({status:document.querySelector(".setup-execution").textContent,focus:hydractrl.performance.getFocusedOutput(),messages:[...document.querySelectorAll(".saved-notification")].map(n=>n.textContent)})`,
              );
              if (!report.status.includes("Rebuilding")) break;
            }
            const after = await inMain("return " + OUTPUT_WINDOW + ".id");
            check(
              "Setup action " + expected,
              report.status.endsWith(expected) &&
                (text === "(" ? before === after : before !== after) &&
                (expected !== "Setup changed" || report.focus === "b"),
              JSON.stringify({ before, after, report }),
            );
          }
          const same = await inMain("return " + OUTPUT_WINDOW + ".id");
          const snapshot = await inMainWindow(
            `({focus:hydractrl.performance.getFocusedOutput(),source:_editorProxy.getTabCode("setup"),mirror:hydractrl.plugins.getApi("desktop-mirror").getStatus().active})`,
          );
          check(
            "focus, draft and mirror survive replacement",
            snapshot.focus === "b" && snapshot.source === valid + " // newer" && snapshot.mirror,
            JSON.stringify(snapshot),
          );
          await inMainWindow(
            "hydractrl.performance.focus('a');setDraft(" +
              JSON.stringify(setup("return vec4(0.);")) +
              ");document.getElementById('run-btn').click();true",
          );
          await sleep(700);
          const conflict = await inMainWindow(
            "document.querySelector('.error-notification')?.textContent",
          );
          check(
            "ordinary modified GLSL conflicts without replacement",
            same === (await inMain("return " + OUTPUT_WINDOW + ".id")) &&
              conflict?.includes("Conflicting GLSL"),
            conflict,
          );
          await inMainWindow(
            "hydractrl.performance.focus('a'); document.querySelector('[data-tab=main]').click();true",
          );
        } finally {
          await inMain("electron.dialog.showMessageBox=globalThis.savedBox");
        }
        await inMainWindow('hydractrlDesktop.stopOutput("b")');
        await inMainWindow("hydractrlDesktop.updateSettings({outputB:{enabled:false}})");
      }
      if (flag("--biotech") && mirrored?.active) {
        const outputB =
          'BrowserWindow.getAllWindows().find(w=>(!w.isDestroyed() && !w.webContents.isDestroyed() && w.webContents.isOffscreen())&&w.webContents.getURL().includes("outputId=b"))';
        async function benchmark(dual) {
          if (!flag("--trials")) return;
          const heads = dual ? [inOutput, (code) => inWindow(outputB, "B", code)] : [inOutput];
          const ui = (code) => inMainWindow("(()=>{" + code + ";return true})()");
          await ui('hydractrl.performance.focus("a")');
          await sleep(2200);
          const rgb = await Promise.all(
            heads.map((run) =>
              run(
                "mainHydra.o[0].fbos.some(framebuffer=>mainHydra.o[0].regl.read({framebuffer}).some((v,i)=>i%4!==3&&v>5))",
              ),
            ),
          );
          check(
            "RGB at 720p " + heads.length + " sender(s)",
            rgb.every(Boolean),
            JSON.stringify(rgb),
          );
          const metrics = () =>
            inMain(
              "return app.getAppMetrics().map(m=>[m.type,m.cpu.percentCPUUsage,m.memory.workingSetSize])",
            );
          for (const mode of ["closed", "metadata", "monitor", "calibration"]) {
            if (mode === "metadata")
              await ui('document.querySelector(".editor-tabs button:last-child").click()');
            if (mode === "monitor")
              await ui(
                'document.querySelector("[data-tab=main]").click();Array.from(document.querySelectorAll(".editor-footer-left button")).find(b=>b.textContent==="MOD").click()',
              );
            if (mode === "calibration")
              await ui(
                'window.modTrial=setInterval(()=>{const el=document.querySelector(".mod-controls label input[type=number]");if(el){el.value=Number(el.value)>0.2?0.1:0.3;el.dispatchEvent(new Event("change"))}},300)',
              );
            await sleep(700);
            for (let i = 0; i < 2; i++) {
              const before = await getState();
              await metrics();
              const timings = await Promise.all(
                heads.map((run) =>
                  run(`new Promise(resolve=>{
 const frames=[];let last=performance.now();const start=last;
 function tick(){
 const t=performance.now();frames.push(t-last);last=t;
 if(t-start<3000)return requestAnimationFrame(tick);
 frames.sort((a,b)=>a-b);const q=p=>+frames[Math.floor(p*frames.length)].toFixed(2);
 resolve({frames:frames.length,median:q(.5),p95:q(.95),p99:q(.99),late:frames.filter(f=>f>16.67).length})
 }requestAnimationFrame(tick)
 })`),
                ),
              );
              const after = await getState(),
                cpu = await metrics();
              const ms = await inMainWindow(
                '(async()=>{const start=performance.now();slotsPanel.variationApi.choose("' +
                  (i ? "initial" : "iris-preset-1") +
                  '");await slotsPanel.confirmPendingSlot();return performance.now()-start})()',
              );
              console.log(
                "TRIAL " +
                  JSON.stringify({
                    mode,
                    i,
                    timings,
                    ms,
                    outputs: ["output", "outputB"]
                      .slice(0, heads.length)
                      .map((k) => [after[k].fps, after[k].droppedFrames - before[k].droppedFrames]),
                    cpu: cpu.reduce((n, m) => n + m[1], 0),
                    memory: cpu.reduce((n, m) => n + m[2], 0),
                    gpu: cpu.find((m) => m[0] === "GPU"),
                  }),
              );
            }
          }
          await ui(
            'clearInterval(window.modTrial);document.querySelector(".mod-controls button:nth-of-type(2)").click()',
          );
        }
        if (flag("--trials")) {
          await inMainWindow("slotsPanel.loadSlot(0,true,0)");
          await benchmark(false);
        }
        const readB = () => inWindow(outputB, "B", "hydractrlOutput.monitor()");
        await inMainWindow(
          "hydractrlDesktop.updateSettings({outputB:{enabled:true,width:1280,height:720,frameRate:60}})",
        );
        await inMainWindow('hydractrlDesktop.startOutput("b")');
        for (let i = 0; i < 80 && !(await getState()).outputB?.fps; i++) await sleep(250);
        await sleep(800);
        const first = await inMainWindow("slotsPanel.loadSlot(0,true,0)");
        const second = await inMainWindow(
          'hydractrl.performance.focus("b");slotsPanel.loadSlot(1,true,0)',
        );
        check(
          "Specimen A and B recall",
          first && second,
          JSON.stringify((await getState()).outputB),
        );
        await benchmark(true);
        const beforeB = await readB();
        const startA = await inOutput("hydractrlOutput.monitor()");
        await inMainWindow(
          'hydractrl.performance.focus("a");slotsPanel.variationApi.choose("iris-preset-1");slotsPanel.confirmPendingSlot().then(()=>true)',
        );
        await sleep(450);
        const bloom = await inOutput("hydractrlOutput.monitor()");
        check(
          "E1 same-run Bloom",
          bloom.zoom === 1.6 && bloom.elapsed > startA.elapsed,
          JSON.stringify(bloom),
        );
        await inMainWindow(
          'slotsPanel.variationApi.choose("initial");slotsPanel.confirmPendingSlot().then(()=>true)',
        );
        await inMainWindow(
          'Array.from(document.querySelectorAll(".editor-footer-left button")).find(b=>b.textContent==="MOD").click();true',
        );
        await sleep(750);
        check(
          "MOD live targets",
          await inMainWindow(
            'Array.from(document.querySelectorAll(".mod-controls button")).some(b=>b.textContent.includes("Position"))',
          ),
        );
        const modUI = (body) =>
          inMainWindow(
            `(()=>{const panel=document.querySelector(".mod-panel"),enable=panel.querySelector(".mod-enable"),target=()=>Array.from(panel.querySelectorAll(".targets button")).find(b=>b.textContent.includes("Memory")),click=name=>Array.from(panel.querySelectorAll("button")).find(b=>b.textContent===name).click(),status=()=>panel.querySelector("pre").textContent; ${body}})()`,
          );
        await modUI('click("Disable");return true');
        // The monitor and draft badge arrive independently over renderer IPC.
        let disabled;
        for (let attempt = 0; attempt < 30; attempt++) {
          await sleep(100);
          disabled = await modUI(
            'return {reading:status(),header:panel.querySelector("header").textContent}',
          );
          if (
            disabled.reading === "Disabled" &&
            disabled.header.includes("Unsaved · Output A · Position → Instrument")
          )
            break;
        }
        check(
          "Legacy Position disable and unsaved scope",
          disabled.reading === "Disabled" &&
            disabled.header.includes("Unsaved · Output A · Position → Instrument"),
          JSON.stringify(disabled),
        );
        await inMainWindow(
          'Array.from(document.querySelectorAll(".editor-footer-left button")).find(b=>b.textContent==="Presets").click();hydractrl.performance.focus("b");true',
        );
        await sleep(650);
        check(
          "B has independent presets and MOD status",
          await modUI(
            'return document.querySelector(".bt-presets small").textContent.includes("B  /  Halo")&&!panel.querySelector("header").textContent.includes("Unsaved")&&document.querySelectorAll(".bt-presets article button").length===1',
          ),
        );
        await inMainWindow('hydractrl.performance.focus("a");true');
        await sleep(650);
        check(
          "A retains its draft and manual preset is clean",
          await modUI(
            'return panel.querySelector("header").textContent.includes("Unsaved")&&!document.querySelector(".bt-presets strong").textContent.includes("*")',
          ),
        );
        await modUI(
          'click("Reset to Saved");document.querySelector(".bt-presets header button:last-child").click();return true',
        );
        await sleep(650);
        check(
          "Legacy reset restores processor and UI",
          await modUI(
            'return status().includes("2 active")&&enable.textContent==="Disable"&&!panel.querySelector("header").textContent.includes("Unsaved")&&panel.querySelector(".targets button").textContent.includes("Free")',
          ),
        );
        check(
          "Memory is eligible without a knob",
          await modUI(
            'target().click();return enable.textContent==="Create modulation" && panel.querySelectorAll(".targets button").length===3',
          ),
        );
        check(
          "Follower displays and edits milliseconds to 95%",
          await modUI(`
            enable.click();click("Punch");
            const field=name=>Array.from(panel.querySelectorAll(".fields label")).find(l=>l.textContent===name+" (ms to 95%)").querySelector("input");
            const ok=Math.abs(field("Attack").valueAsNumber-10*Math.log(20))<0.001 &&
              Math.abs(field("Release").valueAsNumber-420*Math.log(20))<0.001;
            field("Attack").value="250";field("Attack").dispatchEvent(new Event("change"));
            const edited=field("Attack").valueAsNumber===250;
            click("Glide");return ok&&edited;
          `),
        );
        await sleep(500);
        check(
          "Created configuration stays off",
          await modUI(
            'return status()==="Disabled"&&enable.textContent==="Enable"&&!panel.querySelector(".inline-toggle")',
          ),
        );
        await modUI("enable.click();return true");
        await sleep(700);
        check(
          "Memory active with unity multiplier",
          await modUI(
            'return status().includes("3 active")&&panel.querySelector("small").textContent.includes("Depth only")',
          ),
          JSON.stringify(
            await modUI(
              'return [status(),panel.querySelector("output").textContent,panel.querySelector("small").textContent]',
            ),
          ),
        );
        await modUI(
          'panel.querySelector(".fields + div select").value="Scene";click("Save");return true',
        );
        await inMainWindow("slotsPanel.loadSlot(0,true,0)");
        await sleep(750);
        check(
          "Memory retained on scene recall",
          await modUI(
            'target().click();return enable.textContent==="Disable"&&panel.querySelector("small").textContent.includes("Glide")',
          ),
        );
        await modUI("enable.click();return true");
        await sleep(500);
        check(
          "Disable returns Memory to manual",
          await modUI(
            'return status()==="Disabled"&&panel.querySelector(".readings span:last-child b").textContent==="0.830"',
          ),
        );
        await modUI('click("Restore Inherited");return true');
        check(
          "Removed configuration remains eligible",
          await modUI('return enable.textContent==="Create modulation"'),
        );
        await inMainWindow(
          'document.querySelector(".mod-controls button:nth-of-type(2)").click();true',
        );
        await inMainWindow(`hydractrl.performance.focus("a");document.querySelector('.editor-tabs button:last-child').click();
 const view=document.querySelector(".metadata-panel .cm-content").cmView.rootView.view
 view.dispatch({changes:{from:0,to:view.state.doc.length,insert:'{"zoom":1.8,"damping":0.32}'}})
 Array.from(document.querySelectorAll(".metadata-panel button")).find(b=>b.textContent==="Save & Apply").click();true`);
        await sleep(1100);
        console.log(
          "Preview result",
          await inMainWindow("document.querySelector('.metadata-panel output').textContent"),
        );
        check(
          "Metadata subview across focus",
          await inMainWindow(`(()=>{const click=t=>Array.from(document.querySelectorAll(".metadata-panel button")).find(b=>b.textContent===t).click();
 click("Resolved");hydractrl.performance.focus("b");hydractrl.performance.focus("a");
 const ok=document.querySelector(".resolved-values [data-origin=instrument]")&&document.querySelector(".metadata-panel [aria-pressed=true]")?.textContent==="Resolved"&&document.querySelector(".editor-tabs button:last-child").classList.contains("active");click("Source");return ok})()`),
        );
        const afterA = await inOutput("hydractrlOutput.monitor()"),
          afterB = await readB();
        check(
          "M4 shared save, targeted preview and continuous B",
          afterA?.damping === 0.32 &&
            afterA?.zoom === 1.8 &&
            afterB?.damping === 0.65 &&
            afterB?.zoom === 2.4 &&
            afterB.elapsed > beforeB.elapsed,
          JSON.stringify({ beforeB, afterA, afterB }),
        );
        await inMainWindow(
          'document.querySelector("[data-tab=main]").click();slotsPanel.loadSlot(1,true,0)',
        );
        check("M4 fresh recall", await inOutput("hydractrlOutput.monitor()?.damping===0.32"));
        await runInEditor(
          'hydractrl.runtime.onDispose(()=>globalThis.failedDisposed=true); midiParam("Partial",{min:0,max:1,default:0});await new Promise(resolve=>setTimeout(resolve,250));throw Error("review failure")',
        );
        await inMainWindow('hydractrl.performance.focus("b")');
        for (
          let i = 0;
          i < 40 &&
          !(await inOutput(
            "Boolean(window.failedDisposed&&hydractrlOutput.monitor()?.damping===0.32)",
          ));
          i++
        )
          await sleep(100);
        check(
          "B3 delayed failure with focus B restores A and disposes failed run",
          (await inOutput(
            "Boolean(window.failedDisposed&&hydractrlOutput.monitor()?.damping===0.32)",
          )) && (await readB())?.damping === 0.65,
        );
        await inMainWindow(`(()=>{
 document.querySelector('.editor-tabs button:last-child').click()
 const v=document.querySelector('.metadata-panel .cm-content').cmView.rootView.view
 v.dispatch({changes:{from:0,to:v.state.doc.length,insert:'{"damping":1,"damping":2}'}})
 document.querySelector('#save-btn').click()
 hydractrl.performance.focus("a")
 return true
 })()`);
        const recovered = await inMainWindow(
          `[hydractrl.performance.getFocusedOutput(),document.querySelector('.metadata-panel .cm-content').innerText,document.querySelector('.metadata-panel output').textContent,JSON.parse(localStorage.getItem("hydractrl-collection-v2")).banks[0].metadata.biotech.instruments.iris.damping]`,
        );
        check(
          "C2 draft follows shared instrument across focus",
          recovered[0] === "a" &&
            recovered[1] === '{"damping":1,"damping":2}' &&
            recovered[3] === 0.32,
          JSON.stringify(recovered),
        );
        await inMainWindow('document.querySelector("[data-tab=main]").click();true');
        await inMainWindow('hydractrlDesktop.stopOutput("b")');
        await inMainWindow("hydractrlDesktop.updateSettings({outputB:{enabled:false}})");
      }
      await inMainWindow("window.hydractrlDesktop.stopOutput()");
      await sleep(500);
      const stopped = (await getState()).output;
      check("output stops", stopped.state === "stopped", stopped.state, { optional });
      if (mirrored?.active) {
        const after = await mirrorStatus();
        const visible = await inMainWindow(
          '(document.querySelector("#hydra-canvas canvas:not([hidden])") || {}).className || "hydra"',
        );
        check(
          "the interface renders on its own again once the output stops",
          after?.active === false && visible !== "desktop-mirror",
          `${JSON.stringify(after)} ${visible}`,
        );
      }
    } else {
      const started = await inMainWindow("window.hydractrlDesktop.startOutput()");
      const after = (await getState()).output;
      check(
        "startOutput refuses gracefully when unavailable",
        started === false && after.state === "error",
        after.error,
      );
    }

    // Media: images and videos dropped on the editor go to the media folder,
    // which the server serves at /media/
    const mediaState = (await getState()).media;
    const mediaDir = join(dirname(dirname(state.app.logPath)), "media");
    check(
      "media folder defaults to the app's data folder",
      mediaState?.folder === mediaDir && mediaState.isDefault && mediaState.available,
      JSON.stringify(mediaState),
    );
    const pixel = join(mediaFiles, "smoke pixel.png");
    writeFileSync(pixel, PIXEL_PNG);
    if (noGpu) {
      // No interface to drop on: put the file in the folder by hand
      console.log("SKIP dropping a file on the editor (the interface needs WebGL)");
      mkdirSync(mediaDir, { recursive: true });
      copyFileSync(pixel, join(mediaDir, "smoke pixel.png"));
    } else {
      // The About panel covers the editor on a first start
      const point = await inMainWindow(`(() => {
        const info = document.getElementById("info-panel");
        if (info) info.style.display = "none";
        const box = document.querySelector("#editor-content .cm-content").getBoundingClientRect();
        const point = { x: Math.round(box.left + 60), y: Math.round(box.top + 8) };
        return { ...point, onEditor: Boolean(document.elementFromPoint(point.x, point.y)?.closest(".cm-editor")) };
      })()`);
      await dropFiles(MAIN_WINDOW, [pixel], point);
      const line = 's0.initImage("/media/smoke pixel.png");';
      let code = "";
      for (let i = 0; i < 40 && !code.includes(line); i++) {
        await sleep(250);
        code = await inMainWindow("window._editorProxy._editor.getCode()");
      }
      check(
        "a file dropped on the editor adds a line that loads it",
        point.onEditor && code.includes(line),
        code.split("\n").slice(0, 2).join(" | "),
      );
      check(
        "the dropped file is copied into the media folder",
        existsSync(join(mediaDir, "smoke pixel.png")) && existsSync(pixel),
      );
      const loaded = await inMainWindow(`new Promise((resolve) => {
        const image = new Image();
        image.crossOrigin = "anonymous";
        image.onload = () => resolve(image.width);
        image.onerror = () => resolve(-1);
        image.src = "/media/smoke pixel.png";
      })`);
      check("the interface loads it the way hydra does", loaded === 1, `width ${loaded}`);
    }
    const served = await fetchMedia("/media/smoke%20pixel.png");
    check(
      "the server serves the media folder at /media/",
      served.status === 200 && served.type === "image/png" && served.bytes.equals(PIXEL_PNG),
      `${served.status} ${served.type}`,
    );
    const ranged = await fetchMedia("/media/smoke%20pixel.png", { Range: "bytes=0-7" });
    check("media answers byte ranges", ranged.status === 206 && ranged.bytes.length === 8);

    const otherFolder = join(mediaFiles, "other media");
    mkdirSync(otherFolder, { recursive: true });
    writeFileSync(join(otherFolder, "other.png"), PIXEL_PNG);
    const pidBeforeSwitch = (await getState()).server.pid;
    await inMainWindow(
      `window.hydractrlDesktop.updateSettings({ media: { folder: ${JSON.stringify(otherFolder)} } }).then(() => true)`,
    );
    let switched = null;
    for (let i = 0; i < 20 && switched?.status !== 200; i++) {
      await sleep(150);
      switched = await fetchMedia("/media/other.png");
    }
    const oldFile = await fetchMedia("/media/smoke%20pixel.png");
    check(
      "the server follows a new media folder without restarting",
      switched?.status === 200 &&
        oldFile.status === 404 &&
        (await getState()).server.pid === pidBeforeSwitch,
      `new ${switched?.status}, old ${oldFile.status}`,
    );
    await inMainWindow(
      'window.hydractrlDesktop.updateSettings({ media: { folder: "" } }).then(() => true)',
    );
    let restored = null;
    for (let i = 0; i < 20 && restored?.status !== 200; i++) {
      await sleep(150);
      restored = await fetchMedia("/media/smoke%20pixel.png");
    }
    check("Use Default goes back to the app's media folder", restored?.status === 200);

    // Settings window
    await inMainWindow('window.hydractrlDesktop.openSettings("resolution")');
    let serverText = "";
    for (let i = 0; i < 60 && !String(serverText).startsWith("http"); i++) {
      await sleep(250);
      serverText = await inSettings('document.getElementById("server-url").textContent').catch(
        () => "",
      );
    }
    check(
      "settings window opened and shows the server address",
      String(serverText).startsWith("http://127.0.0.1:"),
      String(serverText),
    );
    if (!noGpu) {
      check(
        "unified settings opens directly to Output",
        await inSettings('!document.getElementById("settings-output").hidden'),
      );
      if (process.env.HYDRACTRL_SCREENSHOTS) {
        const path = join(process.env.HYDRACTRL_SCREENSHOTS, "desktop-settings-output.png");
        await inMain(
          `const w = ${SETTINGS_WINDOW}; const image = await w.webContents.capturePage(); process.mainModule.require("node:fs").writeFileSync(${JSON.stringify(path)}, image.toPNG()); return true;`,
        );
      }
      await inSettings(
        'document.querySelector("[aria-controls=settings-navigation]").click(); true',
      );
      check(
        "navigation controls are mounted in the native Settings window",
        await inSettings(
          '!document.getElementById("settings-navigation").hidden && document.getElementById("bank-scene-confirmation-mode").value === "automatic"',
        ),
      );
      await inSettings('document.getElementById("detach-bank-scene-navigation").click(); true');
      const navigationWindow =
        'BrowserWindow.getAllWindows().find((w) => w.getTitle() === "HYDRACTRL Bank/Scene Navigation")';
      let sceneRows = 0;
      for (let i = 0; !sceneRows && i < 30; i++) {
        await sleep(100);
        sceneRows = await inWindow(
          navigationWindow,
          "navigation",
          'document.querySelectorAll("#scenes .scene").length',
        ).catch(() => 0);
      }
      check(
        "Detached preset selector",
        await inWindow(
          navigationWindow,
          "navigation",
          'Boolean(document.querySelector("select[aria-label]"))',
        ),
      );
      check("the native preselector shows all 16 scene rows", sceneRows === 16);
      if (sceneRows) {
        await inWindow(
          navigationWindow,
          "navigation",
          'document.getElementById("reattach").click(); true',
        );
        await sleep(100);
        check(
          "native reattach restores the slots panel",
          await inMainWindow(
            '!document.querySelector(".slots-panel").classList.contains("navigation-detached")',
          ),
        );
      }
      await inSettings('document.querySelector("[aria-controls=settings-general]").click(); true');
    }
    await inSettings('document.querySelector("label:has(#allowNetwork) .track").click(); true');
    await sleep(400);
    check(
      state.app.portable ? "Portable network switch locked off" : "switch toggles a server setting",
      state.app.portable
        ? await inSettings(
            'document.getElementById("allowNetwork").disabled&&!document.getElementById("allowNetwork").checked',
          )
        : await inSettings('document.getElementById("allowNetwork").checked'),
    );
    await inSettings(
      'window.hydractrlDesktop.updateSettings({ output: { name: "SmokeTest", width: 3840, height: 2160, frameRate: 30 } }).then(() => true)',
    );
    await sleep(600);
    const stateAfter = await getState();
    const settingsFile = join(dirname(dirname(stateAfter.app.logPath)), "settings.json");
    const saved = existsSync(settingsFile) ? JSON.parse(readFileSync(settingsFile, "utf8")) : null;
    check(
      "settings persisted to disk",
      saved?.output?.name === "SmokeTest" &&
        saved?.output?.width === 3840 &&
        saved?.server?.allowNetwork === !state.app.portable,
      settingsFile,
    );
    const rendered = await inSettings(
      'JSON.stringify({ name: document.getElementById("name").value, preset: document.getElementById("preset").value, rate: document.getElementById("frameRate").value })',
    );
    check(
      "settings window re-rendered from state",
      rendered === '{"name":"SmokeTest","preset":"3840x2160","rate":"30"}',
      rendered,
    );
    const checked = await inMain(
      'const menu = Menu.getApplicationMenu().items.find((i) => i.label === "Output"); const res = menu.submenu.items.find((i) => i.label === "Resolution").submenu.items.find((i) => i.checked); const rate = menu.submenu.items.find((i) => i.label === "Frame Rate").submenu.items.find((i) => i.checked); return { res: res && res.label, rate: rate && rate.label };',
    );
    check(
      "menu checkmarks follow settings",
      /4K/.test(String(checked.res)) && checked.rate === "30 fps",
      JSON.stringify(checked),
    );
    const clamped = await inMainWindow(
      'window.hydractrlDesktop.updateSettings({ output: { width: -5, name: "" } })',
    );
    check(
      "invalid settings are clamped",
      clamped.output.width === 16 && clamped.output.name === "SmokeTest",
      JSON.stringify(clamped.output),
    );
    const mediaRow = await inSettings(
      'JSON.stringify({ text: document.getElementById("media-folder").textContent, title: document.getElementById("media-folder").title })',
    );
    check(
      "settings window shows the media folder",
      JSON.parse(mediaRow).title === mediaDir && JSON.parse(mediaRow).text.endsWith("media"),
      mediaRow,
    );
    await sleep(2000);
    check(
      "settings window still open after updates",
      (await windowTitles()).includes("HYDRACTRL Settings"),
    );
    if (process.env.HYDRACTRL_LINK_TEST_PEER) {
      await runLinkSmoke({
        peerPath: process.env.HYDRACTRL_LINK_TEST_PEER,
        check,
        inMainWindow,
        inOutput,
        inSettings,
        runInEditor,
        getState,
        restartOutput: () => inMainWindow("window.hydractrlDesktop.restartOutput()"),
        optionalOutput: flag("--optional-output"),
        noGpu,
      });
    }
    await inSettings(
      'document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); true',
    );
    await sleep(800);
    check(
      "Escape closes the settings window",
      !(await windowTitles()).includes("HYDRACTRL Settings"),
    );

    // Quit and verify cleanup
    const serverPid = stateAfter.server.pid;
    const logPath = stateAfter.app.logPath;
    // Detach the inspector before quitting: an attached debugger session keeps
    // the process alive after Electron's quit sequence has run.
    await inMain("setTimeout(() => app.quit(), 800); return true;");
    ws.close();
    const code = await Promise.race([exitPromise, sleep(20000).then(() => "timeout")]);
    check("app quits cleanly", code === 0, `exit ${code}`);
    await sleep(1000);
    if (serverPid) {
      let alive = true;
      try {
        process.kill(serverPid, 0);
      } catch {
        alive = false;
      }
      check("server process stopped on quit", !alive, `pid ${serverPid}`);
    }
    let portFree = false;
    try {
      await fetch(`${stateAfter.server.url}/api/capabilities`);
    } catch {
      portFree = true;
    }
    check(
      "server port released on quit",
      portFree || stateAfter.server.mode === "attached",
      stateAfter.server.url,
    );
    const log = existsSync(logPath) ? readFileSync(logPath, "utf8") : "";
    check(
      "log records startup and shutdown",
      /starting \(/.test(log) && /shutting down/.test(log),
      logPath,
    );
    check(
      "the main process took the interface's request for frames",
      !noGpu ? !/desktop:set-mirror failed/.test(log) : true,
      (log.match(/desktop:set-mirror failed.*/) || [""])[0],
    );
    if (process.env.HYDRACTRL_LINK_TEST_PEER) {
      const pid = linkHelperPid(logPath);
      check(
        "Link helper exited cleanly on app quit",
        Boolean(pid) && log.includes(`[link] helper exited (PID ${pid}, code 0)`),
        pid && `pid ${pid}`,
      );
    }
    ws.close();
  } catch (error) {
    check("smoke test completed", false, String(error.message || error).slice(0, 300));
    printOutputTail();
  }
  await finish();
}

main();
