const { contextBridge, ipcRenderer, webFrame } = require("electron");

// A restored source and a hidden output have no pointer gesture of their own.
if (process.platform === "win32") {
  contextBridge.exposeInMainWorld("hydractrlLoopback", {
    activate: () =>
      webFrame.executeJavaScript('window.dispatchEvent(new Event("hydractrl:loopback"))', true),
  });
}

contextBridge.exposeInMainWorld("hydractrlLinkTiming", {
  snapshot: () => ipcRenderer.invoke("link:snapshot"),
});
