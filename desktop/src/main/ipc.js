/**
 * IPC surface between the windows and the main process. Every handler checks
 * that the caller is one of our windows, catches everything, and answers
 * with a plain result object so a renderer never sees a rejected promise.
 * Handlers get the call's arguments, and `this.sender`, the calling window's
 * webContents, for the few that care which window asked.
 */
import { describeError } from "./log.js";

export const IPC = Object.freeze({
  getState: "desktop:get-state",
  sampleOutputAudio: "desktop:sample-output-audio",
  startOutput: "desktop:start-output",
  stopOutput: "desktop:stop-output",
  toggleOutput: "desktop:toggle-output",
  saveExport: "desktop:save-export",
  rebuildOutput: "desktop:rebuild-output",
  restartOutput: "desktop:restart-output",
  updateSettings: "desktop:update-settings",
  openSettings: "desktop:open-settings",
  settingsReady: "desktop:settings-ready",
  openLogs: "desktop:open-logs",
  openExternal: "desktop:open-external",
  retryServer: "desktop:retry-server",
  copyServerUrl: "desktop:copy-server-url",
  openOutputPage: "desktop:open-output-page",
  importMedia: "desktop:import-media",
  openMediaFolder: "desktop:open-media-folder",
  chooseMediaFolder: "desktop:choose-media-folder",
  getGraphicsPreference: "desktop:get-graphics-preference",
  setGraphicsPreference: "desktop:set-graphics-preference",
  openGraphicsSettings: "desktop:open-graphics-settings",
  /** The interface asks for (true) or lets go of (false) the output's frames. */
  setMirror: "desktop:set-mirror",
  /** Push channel: the full app state, on every change. */
  state: "desktop:state",
  /** Push channel: ask the settings window to focus a section. */
  focusSection: "desktop:focus-section",
});

export function registerIpc({ ipcMain, isTrustedSender, handlers, log }) {
  const registered = [];
  for (const [name, channel] of Object.entries(IPC)) {
    const handler = handlers[name];
    if (typeof handler !== "function") continue;
    const wrapped = async (event, ...args) => {
      if (!isTrustedSender(event.sender)) {
        log.warn(`ignored ${channel} from an untrusted window`);
        return { ok: false, error: "untrusted sender" };
      }
      try {
        const value = await handler.call(
          { sender: event.sender, frame: event.senderFrame },
          ...args,
        );
        return { ok: true, value };
      } catch (error) {
        log.error(`${channel} failed: ${describeError(error)}`);
        return { ok: false, error: error?.message || String(error) };
      }
    };
    ipcMain.handle(channel, wrapped);
    registered.push(channel);
  }
  return {
    channels: registered,
    dispose() {
      for (const channel of registered) ipcMain.removeHandler(channel);
    },
  };
}
