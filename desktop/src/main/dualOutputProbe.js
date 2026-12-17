import { BrowserWindow } from "electron";
import { createOutputManager } from "./output.js";

export const PROBE_A_NAME = "HYDRACTRL A";
export const PROBE_B_NAME = "HYDRACTRL B";

/** Count paint events and successful Windows sends without replacing the bridge or its sender. */
export function createInstrumentedBridge(createTextureBridgeWith, TextureSender) {
  return async (options) => {
    const counters = { paints: 0, sends: 0, sendErrors: 0 };
    let window;
    let sender;
    const createBridge = createTextureBridgeWith({
      createWindow(windowOptions) {
        window = new BrowserWindow(windowOptions);
        window.webContents.on("paint", () => {
          counters.paints += 1;
        });
        return window;
      },
      createSender(name, width, height) {
        const native = new TextureSender(name, width, height);
        sender = native;
        return {
          send(...args) {
            try {
              native.send(...args);
              counters.sends += 1;
            } catch (error) {
              counters.sendErrors += 1;
              throw error;
            }
          },
          stop: () => native.stop(),
        };
      },
    });
    try {
      const bridge = await createBridge(options);
      bridge.readProbeCounters = () => ({ ...counters });
      return bridge;
    } catch (error) {
      try {
        sender?.stop();
      } finally {
        if (window && !window.isDestroyed()) window.destroy();
      }
      throw error;
    }
  };
}

export function createDualOutputProbe(options) {
  let settings = {
    name: PROBE_B_NAME,
    width: 1280,
    height: 720,
    frameRate: 30,
    includeAlpha: true,
    preview: false,
  };
  const manager = createOutputManager({
    ...options,
    getSettings: () => settings,
    getOutputPath: () => "/output?dual-probe&alpha",
  });

  function configure(partial, changed) {
    settings = { ...settings, ...partial };
    return manager.applySettings(settings, changed);
  }

  return {
    dispose: manager.dispose,
    status() {
      const state = manager.getStatus();
      return { ...state, ...settings, ...manager.getProbeCounters() };
    },
    menu() {
      const active = manager.getStatus().state;
      const canStart = active === "stopped" || active === "error";
      return {
        label: "Dual Output Test",
        submenu: [
          { label: "Start B", enabled: canStart, click: () => manager.start() },
          { label: "Stop B", enabled: !canStart, click: () => manager.stop() },
          { type: "separator" },
          ...[
            [1280, 720],
            [960, 540],
          ].map(([width, height]) => ({
            label: `B Resolution ${width}×${height}`,
            type: "radio",
            checked: width === settings.width,
            click: () => configure({ width, height }, ["output.width", "output.height"]),
          })),
          { type: "separator" },
          ...[30, 60].map((frameRate) => ({
            label: `B Frame Rate ${frameRate}`,
            type: "radio",
            checked: frameRate === settings.frameRate,
            click: () => configure({ frameRate }, ["output.frameRate"]),
          })),
        ],
      };
    },
  };
}
