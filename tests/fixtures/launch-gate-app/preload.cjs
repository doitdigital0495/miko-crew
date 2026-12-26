const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("mikocrew", {
  app: { healthcheck: () => ipcRenderer.invoke("healthcheck") },
});
