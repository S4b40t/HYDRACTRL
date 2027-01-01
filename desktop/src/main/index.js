import { spawn } from "node:child_process";
import * as fs from "node:fs";
import net from "node:net";
import { isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  BrowserWindow,
  Menu,
  app,
  clipboard,
  desktopCapturer,
  dialog,
  ipcMain,
  powerMonitor,
  powerSaveBlocker,
  screen,
  session,
  shell,
} from "electron";
/**
 * HYDRACTRL desktop: entry point of the Electron main process.
 *
 * Wires the pieces together: a logger, persisted settings, the window
 * manager, the server manager (attach or spawn the HYDRACTRL server), the
 * output manager (Syphon/Spout texture sharing), the media library (images
 * and videos dropped on the editor), the menu and the IPC surface for the
 * windows. All state changes fan out through `broadcast()`.
 */
import { rebuildRenderer } from "./rebuild.js";

import {
  APP_ID,
  APP_NAME,
  ICON_PATH,
  LINK_EXPERIMENT_PROFILE,
  LINK_PRELOAD_PATH,
  PRELOAD_PATH,
  RENDERER_DIR,
  resolvePaths,
  serverCommand,
} from "./config.js";
import {
  PROBE_A_NAME,
  createDualOutputProbe,
  createInstrumentedBridge,
} from "./dualOutputProbe.js";
import { IPC, registerIpc } from "./ipc.js";
import { registerLinkIpc } from "./linkIpc.js";
import { createLinkService } from "./linkService.js";
import { createLogger, describeError } from "./log.js";
import { MAX_IMPORT_FILES, createMediaLibrary } from "./media.js";
import { buildMenuTemplate } from "./menu.js";
import { createOutputManager } from "./output.js";
import { PORTABLE_OUTPUT, configurePortable } from "./portable.js";
import { createSecurityPolicy, isAllowedExternalUrl } from "./security.js";
import { createServerManager } from "./server.js";
import {
  FRAME_RATES,
  RESOLUTION_PRESETS,
  createSettingsStore,
  validateSettings,
} from "./settings.js";
import { createWindowStateStore } from "./windowState.js";
import { createWindowManager, settingsPageUrl } from "./windows.js";
import {
  WINDOWS_GRAPHICS_SETTINGS,
  activeGraphicsRenderer,
  windowsGraphicsPreference,
} from "./windowsGraphics.js";

const linkExperiment =
  app.isPackaged && fs.existsSync(join(process.resourcesPath, "link-experiment"));
const appName = linkExperiment ? LINK_EXPERIMENT_PROFILE : APP_NAME;
app.setName(appName);
if (linkExperiment) {
  const profile =
    app.commandLine.getSwitchValue("user-data-dir") || join(app.getPath("appData"), appName);
  fs.mkdirSync(profile, { recursive: true });
  app.setPath("userData", profile);
  app.setPath("sessionData", profile);
}
if (process.platform === "win32") app.setAppUserModelId(linkExperiment ? `${APP_ID}.link` : APP_ID);

function start() {
  let portable;
  try {
    portable = configurePortable(app);
  } catch (error) {
    dialog.showErrorBox(APP_NAME, describeError(error));
    app.exit(2);
    return;
  }
  // Scope the lock to the chosen application data directory.
  if (app.requestSingleInstanceLock()) main(portable);
  else app.quit();
}

start();

function main(portable) {
  // hydra's microphone analysis must start without a click, and the render
  // loops must never be throttled while a window is hidden or unfocused.
  app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");
  app.commandLine.appendSwitch("disable-renderer-backgrounding");
  app.commandLine.appendSwitch("disable-background-timer-throttling");

  const packaged = app.isPackaged;
  const paths = resolvePaths({
    packaged,
    resourcesPath: process.resourcesPath,
    userDataPath: app.getPath("userData"),
    platform: process.platform,
  });
  const log = createLogger({ filePath: paths.logFile, fs, mirror: packaged ? null : console });
  log.info(
    `${APP_NAME} desktop ${app.getVersion()} starting (${packaged ? "packaged" : "dev"}, ` +
      `electron ${process.versions.electron}, ${process.platform} ${process.arch})`,
  );

  process.on("uncaughtException", (error) => log.error(`uncaught: ${describeError(error)}`));
  process.on("unhandledRejection", (reason) =>
    log.error(`unhandled rejection: ${describeError(reason)}`),
  );

  const defaults = portable
    ? validateSettings({ output: PORTABLE_OUTPUT })
    : linkExperiment
      ? validateSettings({ server: { port: 13000 }, output: { name: appName } })
      : undefined;
  const settingsStore = createSettingsStore({ filePath: paths.settingsFile, fs, log, defaults });
  settingsStore.load();
  const windowStateStore = createWindowStateStore({ filePath: paths.windowStateFile, fs, log });
  // Images and videos dropped on the editor go to the media folder, which the
  // server we spawn serves at /media/
  const mediaFolder = () => settingsStore.get().media.folder || paths.mediaDir;
  const mediaLibrary = createMediaLibrary({ getFolder: mediaFolder, fs: fs.promises, log });

  let serverManager = null;
  let outputManager = null;
  let secondaryOutput = null;
  let outputAvailability = null;
  let secondaryAutoStart = true;
  let secondaryRoute = false;
  let checkedOutputServer = null;
  const dualOutputSupported = () =>
    !dualProbe && process.platform === "win32" && Boolean(outputAvailability?.available);
  const outputFor = (id = "a") =>
    id === "b" ? secondaryOutput : id === "a" ? outputManager : null;
  let outputProbe = null;
  const dualProbe = process.platform === "win32" && app.commandLine.hasSwitch("dual-output-poc");
  const helperPath = packaged
    ? join(
        process.resourcesPath,
        "link",
        process.platform === "win32" ? "hydractrl-link.exe" : "hydractrl-link",
      )
    : process.env.HYDRACTRL_LINK_PROBE;
  const linkExecutable =
    helperPath && isAbsolute(helperPath) && fs.existsSync(helperPath) ? helperPath : null;
  const link = createLinkService({ executable: linkExecutable, log: log.child("link") });
  let windows = null;
  let lastMenuSignature = null;
  let quitting = false;
  let shutdownDone = false;
  let autoStartArmed = true;
  let lastLoadFailure = null;
  // The interface asked for the output's frames (DesktopMirrorPlugin). Reset
  // whenever its page goes away, until the new page asks again.
  const mirrorRequested = new Set();

  const canChooseGraphics = packaged && process.platform === "win32";
  const settingsUrl = pathToFileURL(join(RENDERER_DIR, "settings.html")).href;

  function requireGraphicsSettings({ sender, frame }) {
    const settings = windows.getSettingsWindow();
    if (
      !canChooseGraphics ||
      !settings ||
      settings.isDestroyed() ||
      sender !== settings.webContents ||
      !frame ||
      frame !== sender.mainFrame ||
      ![settingsUrl, settingsPageUrl(serverManager?.getState().url)].includes(
        frame.url.split("#")[0],
      )
    ) {
      throw new Error("Graphics preferences are only available in HYDRACTRL Settings on Windows.");
    }
  }

  const security = createSecurityPolicy({
    getServerUrl: () => serverManager?.getState().url ?? null,
    settingsPopup: (contents, url) => windows?.settingsPopup(contents, url),
    shell,
    desktopCapturer,
    platform: process.platform,
    log,
  });

  function getMediaState() {
    // A server started outside the app knows nothing of the media folder
    const attached = serverManager?.getState().mode === "attached";
    return {
      folder: mediaFolder(),
      defaultFolder: paths.mediaDir,
      isDefault: !settingsStore.get().media.folder,
      available: !attached,
      unavailableReason: attached
        ? "HYDRACTRL is using a server that was started outside the app, which doesn't " +
          "serve the media folder. Quit that server and restart HYDRACTRL."
        : null,
    };
  }

  function getAppState() {
    return {
      app: {
        name: appName,
        version: app.getVersion(),
        platform: process.platform,
        packaged,
        portable: Boolean(portable),
        logPath: paths.logFile,
        loadFailure: lastLoadFailure,
        electron: process.versions.electron,
        chrome: process.versions.chrome,
      },
      server: serverManager ? serverManager.getState() : { status: "idle", url: null },
      output: outputManager
        ? outputManager.getStatus()
        : { available: false, protocol: null, state: "stopped", unavailableReason: "loading" },
      outputB: secondaryOutput?.getStatus() ?? null,
      dualOutputSupported: dualOutputSupported(),
      dualOutputAvailable: dualOutputSupported() && secondaryRoute,
      settings: settingsStore.get(),
      ...(outputProbe
        ? {
            dualOutputProbe: { a: outputManager?.getProbeCounters(), b: outputProbe.status() },
          }
        : {}),
      linkAvailable: Boolean(linkExecutable),
      media: getMediaState(),
      presets: RESOLUTION_PRESETS,
      frameRates: FRAME_RATES,
    };
  }

  function refreshMenu() {
    const state = getAppState();
    const probe = state.dualOutputProbe?.b;
    const signature = JSON.stringify([
      state.output.state,
      state.output.available,
      state.server.url,
      state.settings,
      probe && [probe.state, probe.width, probe.height, probe.frameRate],
    ]);
    if (signature === lastMenuSignature) return;
    lastMenuSignature = signature;
    const template = buildMenuTemplate({
      platform: process.platform,
      appName,
      state,
      actions: menuActions,
    });
    if (outputProbe) template.push(outputProbe.menu());
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  }

  function broadcast() {
    if (windows) windows.broadcast(IPC.state, getAppState());
    refreshMenu();
  }

  async function updateSettings(partial) {
    if (portable && partial?.server) {
      const { server: _server, ...editable } = partial;
      partial = editable;
    }
    const { settings, changed } = settingsStore.update(partial);
    if (changed.length > 0) {
      log.info(`settings changed: ${changed.join(", ")}`);
      if (changed.includes("link.enabled") || changed.includes("link.quantum")) {
        link.configure(settings.link);
      }
      if (outputManager) {
        const output = dualProbe ? { ...settings.output, name: PROBE_A_NAME } : settings.output;
        await outputManager.applySettings(output, changed);
      }
      syncSecondaryOutput();
      if (secondaryOutput) {
        const secondaryChanges = changed
          .filter((key) => key.startsWith("outputB."))
          .map((key) => key.replace("outputB.", "output."));
        if (secondaryChanges.length)
          await secondaryOutput.applySettings(settings.outputB, secondaryChanges);
      }
      // The server we spawned switches folders straight away; one started
      // later gets the folder in its environment
      if (changed.includes("media.folder")) {
        serverManager?.send({ type: "media-folder", path: mediaFolder() });
      }
    }
    broadcast();
    return settings;
  }

  async function importMedia(files) {
    if (!Array.isArray(files) || files.length === 0) throw new Error("Nothing to import");
    if (files.length > MAX_IMPORT_FILES) {
      throw new Error(`Drop up to ${MAX_IMPORT_FILES} files at a time`);
    }
    const media = getMediaState();
    if (!media.available) throw new Error(media.unavailableReason);
    return mediaLibrary.importFiles(files);
  }

  async function openMediaFolder() {
    const folder = mediaFolder();
    await fs.promises.mkdir(folder, { recursive: true });
    const error = await shell.openPath(folder);
    if (error) throw new Error(error);
    return folder;
  }

  /** Ask for a new media folder; resolves to it, or null when cancelled. */
  async function chooseMediaFolder() {
    const parent = windows?.getSettingsWindow() ?? windows?.getMainWindow();
    const options = {
      title: "Choose the Media Folder",
      defaultPath: mediaFolder(),
      buttonLabel: "Use Folder",
      properties: ["openDirectory", "createDirectory"],
    };
    const result =
      parent && !parent.isDestroyed()
        ? await dialog.showOpenDialog(parent, options)
        : await dialog.showOpenDialog(options);
    const folder = result.filePaths?.[0];
    if (result.canceled || !folder) return null;
    try {
      await fs.promises.access(folder, fs.constants.W_OK);
    } catch (_error) {
      throw new Error(`HYDRACTRL can't write to ${folder}. Choose another folder.`);
    }
    await updateSettings({ media: { folder } });
    return folder;
  }

  /** Forward the output's frames to the interface window while it asks for them. */
  function syncMirror() {
    const main = windows?.getMainWindow();
    const live = main && !main.isDestroyed() && !main.webContents.isDestroyed();
    for (const id of ["a", "b"]) {
      outputFor(id)?.setMirrorTarget(mirrorRequested.has(id) && live ? main.webContents : null);
    }
  }

  function rendererUrl() {
    const state = serverManager?.getState();
    return state?.status === "ready" ? state.url : null;
  }

  function syncSecondaryOutput() {
    const config = settingsStore.get().outputB;
    if (!dualOutputSupported() || !secondaryRoute || !config.enabled) {
      const previous = secondaryOutput;
      secondaryOutput = null;
      previous?.dispose();
      secondaryAutoStart = true;
      return;
    }
    secondaryOutput ??= createOutputManager({
      createBridge: outputAvailability.createBridge,
      availability: outputAvailability,
      linkPreload: LINK_PRELOAD_PATH,
      outputId: "b",
      getRendererUrl: rendererUrl,
      getOutputPath: ({ includeAlpha }) =>
        `/output?primary&outputId=b${includeAlpha ? "&alpha" : ""}`,
      getSettings: () => settingsStore.get().outputB,
      onStatus: broadcast,
      log: log.child("output-b"),
      powerSaveBlocker,
    });
    syncMirror();
    if (secondaryAutoStart && config.autoStart && rendererUrl()) {
      secondaryAutoStart = false;
      secondaryOutput.start();
    }
  }

  function openExternal(url) {
    if (!isAllowedExternalUrl(url)) {
      log.warn(`refused to open ${url}`);
      return false;
    }
    security.openExternally(url);
    return true;
  }

  function openLogs() {
    try {
      fs.mkdirSync(paths.logsDir, { recursive: true });
      if (fs.existsSync(paths.logFile)) shell.showItemInFolder(paths.logFile);
      else shell.openPath(paths.logsDir);
    } catch (error) {
      log.warn(`could not open logs: ${describeError(error)}`);
    }
  }

  function openOutputPage() {
    const url = serverManager?.getState().url;
    if (!url) return false;
    shell.openExternal(`${url}/output`).catch((error) => log.warn(describeError(error)));
    return true;
  }

  function copyServerUrl() {
    const url = serverManager?.getState().url;
    if (url) clipboard.writeText(url);
    return url ?? null;
  }

  function showAbout() {
    const state = getAppState();
    dialog.showMessageBox({
      type: "info",
      title: `About ${APP_NAME}`,
      message: `${APP_NAME} ${state.app.version}`,
      detail:
        "Live visual performance tool built on hydra by Olivia Jack.\n" +
        `Electron ${state.app.electron} · Chromium ${state.app.chrome}\n` +
        `Server: ${state.server.url || "not running"}\n\n` +
        "Licensed under the GNU AGPL v3. Made with ♥ by D17E.",
    });
  }

  const menuActions = {
    toggleOutput: () => outputManager?.toggle(),
    restartOutput: () => outputManager?.restart(),
    setResolution: (width, height) => updateSettings({ output: { width, height } }),
    setFrameRate: (frameRate) => updateSettings({ output: { frameRate } }),
    setPreview: (preview) => updateSettings({ output: { preview } }),
    setIncludeAlpha: (includeAlpha) => updateSettings({ output: { includeAlpha } }),
    setAutoStart: (autoStart) => updateSettings({ output: { autoStart } }),
    setCodeOverlay: (visible) => updateSettings({ codeOverlay: { visible } }),
    openSettings: (section) => windows?.openSettings(section),
    openOutputPage,
    copyServerUrl,
    openMediaFolder: () =>
      openMediaFolder().catch((error) =>
        log.warn(`could not open the media folder: ${describeError(error)}`),
      ),
    reloadUi: () => windows?.reloadApp(),
    toggleDevTools: () => windows?.toggleDevTools(),
    openExternal,
    openLogs,
    showAbout,
  };

  async function loadOutputAvailability() {
    const protocol =
      process.platform === "darwin" ? "Syphon" : process.platform === "win32" ? "Spout" : null;
    if (!protocol) {
      return {
        available: false,
        protocol: null,
        reason:
          "Texture sharing needs macOS (Syphon) or Windows (Spout). " +
          "The interface works here, but there is no shared output.",
        createBridge: null,
      };
    }
    try {
      const module = await import("@napolab/texture-bridge-renderer");
      let createBridge = module.createTextureBridge;
      if (dualProbe) {
        const { TextureSender } = await import("@napolab/texture-bridge-core");
        createBridge = createInstrumentedBridge(module.createTextureBridgeWith, TextureSender);
      }
      return { available: true, protocol, reason: null, createBridge };
    } catch (error) {
      log.error(`texture-sharing module failed to load: ${describeError(error)}`);
      return {
        available: false,
        protocol,
        reason: `The ${protocol} module could not be loaded: ${error.message}`,
        createBridge: null,
      };
    }
  }

  function findFreePort(start) {
    const tryPort = (port) =>
      new Promise((resolve) => {
        const probe = net.createServer();
        probe.unref();
        probe.once("error", () => resolve(false));
        probe.listen({ port, host: "127.0.0.1" }, () => probe.close(() => resolve(true)));
      });
    return (async () => {
      for (let port = start; port < start + 50; port++) {
        if (await tryPort(port)) return port;
      }
      throw new Error(`no free port found between ${start} and ${start + 49}`);
    })();
  }

  function handleServerState(state) {
    if (!windows) return;
    if (state.status === "ready") {
      lastLoadFailure = null;
      windows.loadApp(state.url);
      if (state.mode === "attached" && checkedOutputServer !== state.url) {
        checkedOutputServer = state.url;
        secondaryRoute = false;
        fetch(`${state.url}/api/capabilities`, { signal: AbortSignal.timeout(1500) })
          .then((reply) => reply.json())
          .then((capabilities) => {
            if (rendererUrl() !== state.url) return;
            secondaryRoute = capabilities.performanceContexts === 2;
            syncSecondaryOutput();
            broadcast();
          })
          .catch(() => {});
      } else if (state.mode !== "attached") {
        secondaryRoute = true;
      }
      syncSecondaryOutput();
      if (autoStartArmed && settingsStore.get().output.autoStart && outputManager) {
        const current = outputManager.getStatus().state;
        if (current !== "running" && current !== "starting") {
          autoStartArmed = false;
          outputManager.start().then((ok) => {
            // Leave it armed if the server was the problem, so the next
            // ready transition tries again
            if (!ok && outputManager.getStatus().error?.includes("could not be loaded")) {
              autoStartArmed = true;
            }
          });
        }
      }
    } else if (state.status !== "stopped") {
      checkedOutputServer = null;
      windows.showLoading();
    }
    broadcast();
  }

  async function shutdown() {
    if (shutdownDone) return;
    shutdownDone = true;
    log.info("shutting down");
    const linkStopped = link.stop();
    try {
      outputProbe?.dispose();
      secondaryOutput?.dispose();
      outputManager?.dispose();
    } catch (error) {
      log.warn(`output dispose failed: ${describeError(error)}`);
    }
    try {
      await serverManager?.stop();
    } catch (error) {
      log.warn(`server stop failed: ${describeError(error)}`);
    }
    await linkStopped;
  }

  app.on("second-instance", () => windows?.focusMain());
  app.on("activate", () => windows?.focusMain());
  app.on("child-process-gone", (_event, details) => {
    log.warn(`child process gone: ${details.type} ${details.reason} (${details.exitCode})`);
  });
  app.on("web-contents-created", (_event, contents) => security.attachToContents(contents));
  function flushPortableStorage() {
    if (!portable) return;
    try {
      session.defaultSession.flushStorageData();
    } catch (error) {
      log.warn(`could not flush Portable storage: ${describeError(error)}`);
    }
  }

  app.on("before-quit", () => {
    quitting = true;
    flushPortableStorage();
  });
  app.on("will-quit", (event) => {
    if (shutdownDone) return;
    event.preventDefault();
    shutdown().finally(() => app.quit());
  });
  app.on("window-all-closed", () => app.quit());

  app.whenReady().then(async () => {
    try {
      security.installOnSession(session.defaultSession);
      powerMonitor.on("suspend", () => link.setSuspended(true));
      powerMonitor.on("resume", () => link.setSuspended(false));
      if (process.platform === "darwin") {
        app.setAboutPanelOptions({
          applicationName: APP_NAME,
          applicationVersion: app.getVersion(),
          version: `Electron ${process.versions.electron}`,
          copyright: "Built on hydra by Olivia Jack · AGPL v3 · D17E",
          website: "https://hydractrl.d17e.dev/",
        });
      }

      windows = createWindowManager({
        BrowserWindow,
        screen,
        appName,
        preloadPath: PRELOAD_PATH,
        rendererDir: RENDERER_DIR,
        iconPath: ICON_PATH,
        platform: process.platform,
        windowStateStore,
        log,
        onMainClosed: () => {
          if (!quitting) app.quit();
        },
        onLoadFailed: (failure) => {
          lastLoadFailure = failure;
          broadcast();
        },
        onMainPageChange: () => {
          mirrorRequested.clear();
          syncMirror();
        },
      });
      windows.createMainWindow().on("close", flushPortableStorage);
      windows.showLoading();
      refreshMenu();

      registerIpc({
        ipcMain,
        isTrustedSender: (sender) => windows.isTrustedSender(sender),
        log,
        handlers: {
          getState: () => getAppState(),
          async sampleOutputAudio(id = "a") {
            if (
              this.sender !== windows.getMainWindow()?.webContents ||
              this.frame !== this.sender.mainFrame
            ) {
              throw new Error("Only the interface can sample output audio");
            }
            const manager = outputFor(id);
            const state = manager?.getStatus();
            if (state?.state !== "running" && state?.state !== "starting") {
              return id === "b" ? { source: "Spout B", sample: null } : null;
            }
            const primary = manager.getPrimaryContents();
            const source = id === "b" ? `${state.protocol} B` : state.protocol;
            if (!primary || primary.isDestroyed()) return { source, sample: null };
            const sample = await primary
              .executeJavaScript("window.hydractrlOutput?.sampleAudioMonitor() ?? null")
              .catch(() => null);
            return {
              source,
              sample: primary === manager.getPrimaryContents() ? sample : null,
            };
          },
          startOutput: (id) => outputFor(id)?.start() ?? false,
          stopOutput: (id) => {
            if (id === "b") secondaryAutoStart = false;
            outputFor(id)?.stop();
          },
          toggleOutput: () => outputManager?.toggle() ?? false,
          async saveExport(name, text) {
            const parent = windows.getMainWindow();
            if (this.sender !== parent?.webContents || this.frame !== this.sender.mainFrame)
              throw Error("Controller required");
            const { saveExport } = await import("./saveExport.js");
            return saveExport((options) => dialog.showSaveDialog(parent, options), name, text);
          },
          async rebuildOutput(draft) {
            const parent = windows.getMainWindow();
            if (this.sender !== parent?.webContents || this.frame !== this.sender.mainFrame)
              throw Error("Controller required");
            const list =
              process.platform === "win32"
                ? (await import("@napolab/texture-bridge-core")).listSenders
                : null;
            return rebuildRenderer(
              outputFor(draft.outputId),
              draft,
              async () => {
                if (process.platform !== "win32") return true;
                const { response } = await dialog.showMessageBox(parent, {
                  type: "warning",
                  buttons: ["Cancel", "Rebuild & Run"],
                  defaultId: 0,
                  cancelId: 0,
                  message: "Rebuild Output " + draft.outputId.toUpperCase() + "?",
                  detail:
                    "This will temporarily interrupt its Spout sender and clear its feedback history. The current Setup and Sketch will be executed in a fresh renderer. The other output will continue running.",
                });
                return response === 1;
              },
              list,
            ).catch((error) => {
              log.error("Rebuild Output " + draft.outputId + ": " + error.message);
              return {
                success: false,
                message: error.message,
                rendererUnavailable: !!error.rendererUnavailable,
              };
            });
          },
          restartOutput: () => outputManager?.restart() ?? false,
          updateSettings: (partial) => {
            const { output, outputB, server, media, codeOverlay } = partial ?? {};
            return updateSettings({ output, outputB, server, media, codeOverlay });
          },
          openSettings: (section) => {
            windows.openSettings(typeof section === "string" ? section : undefined);
          },
          settingsReady() {
            return windows.settingsReady(this.sender, this.frame);
          },
          openLogs,
          openExternal: (url) => openExternal(String(url)),
          retryServer: () => serverManager?.retry(),
          copyServerUrl,
          openOutputPage,
          importMedia,
          openMediaFolder,
          chooseMediaFolder,
          async getGraphicsPreference() {
            requireGraphicsSettings(this);
            const [preference, gpu] = await Promise.all([
              windowsGraphicsPreference(app.getPath("exe")),
              app.getGPUInfo("complete").catch(() => null),
            ]);
            return { preference, renderer: activeGraphicsRenderer(gpu) };
          },
          setGraphicsPreference(preference) {
            requireGraphicsSettings(this);
            if (typeof preference !== "string") throw new Error("Unknown graphics preference.");
            return windowsGraphicsPreference(app.getPath("exe"), preference);
          },
          openGraphicsSettings() {
            requireGraphicsSettings(this);
            return shell.openExternal(WINDOWS_GRAPHICS_SETTINGS);
          },
          setMirror(enabled, id = "a") {
            // Only the interface window draws the frames
            const main = windows.getMainWindow();
            if (!main || main.isDestroyed() || this.sender.id !== main.webContents.id) {
              throw new Error("Only the interface window shows the output");
            }
            if (id !== "a" && id !== "b") return false;
            if (enabled === true) mirrorRequested.add(id);
            else mirrorRequested.delete(id);
            syncMirror();
            return mirrorRequested.has(id);
          },
        },
      });
      registerLinkIpc({
        ipcMain,
        getWindows: () => ({
          editor: windows.getMainWindow()?.webContents,
          settings: windows.getSettingsWindow()?.webContents,
          primary: outputManager?.getPrimaryContents(),
          secondary: secondaryOutput?.getPrimaryContents(),
          serverUrl: serverManager?.getState().url,
          settingsUrl,
        }),
        service: link,
        configure: async (next) => (await updateSettings({ link: next })).link,
        clipboard,
        appInfo: () => ({
          version: app.getVersion(),
          platform: process.platform,
          output: outputManager?.getStatus().state,
        }),
      });

      const availability = await loadOutputAvailability();
      outputAvailability = availability;
      const getRendererUrl = rendererUrl;
      outputManager = createOutputManager({
        createBridge: availability.createBridge,
        availability,
        linkPreload: LINK_PRELOAD_PATH,
        getRendererUrl,
        getSettings: () => {
          const output = settingsStore.get().output;
          return dualProbe ? { ...output, name: PROBE_A_NAME } : output;
        },
        ...(dualProbe
          ? {
              getOutputPath: ({ includeAlpha }) =>
                `/output?primary&probe-metrics${includeAlpha ? "&alpha" : ""}`,
            }
          : {}),
        onStatus: () => broadcast(),
        onPreviewClosed: () => {
          settingsStore.update({ output: { preview: false } });
          broadcast();
        },
        log,
        powerSaveBlocker,
      });
      if (dualProbe && availability.available) {
        outputProbe = createDualOutputProbe({
          createBridge: availability.createBridge,
          availability,
          getRendererUrl,
          onStatus: refreshMenu,
          log: log.child("output-b"),
          powerSaveBlocker,
        });
      }
      if (!availability.available) log.warn(`output unavailable: ${availability.reason}`);
      syncMirror();

      const settings = settingsStore.get();
      serverManager = createServerManager({
        port: portable?.port ?? settings.server.port,
        fixedOrigin: Boolean(portable),
        allowNetwork: !portable && settings.server.allowNetwork,
        attachExisting: !linkExperiment,
        command: serverCommand({ packaged, paths }),
        spawn,
        fetch: globalThis.fetch,
        findFreePort,
        log,
        onState: handleServerState,
        getEnv: () => ({ HYDRACTRL_MEDIA_DIR: mediaFolder() }),
      });
      broadcast();
      serverManager.start();
      if (!quitting) link.configure(settings.link);
    } catch (error) {
      log.error(`startup failed: ${describeError(error)}`);
      dialog.showErrorBox(
        `${APP_NAME} could not start`,
        `${error.message}\n\nDetails are in the log:\n${paths.logFile}`,
      );
      app.quit();
    }
  });
}
