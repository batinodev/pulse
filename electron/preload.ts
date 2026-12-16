import { contextBridge, ipcRenderer } from "electron";
import type { Bridge } from "./model";
const bridge: Bridge = {
  call: (action, arg) => ipcRenderer.invoke("action", action, arg),
  listen: (fn) => {
    ipcRenderer.on("state", (_, s) => fn(s));
  },
};
contextBridge.exposeInMainWorld("pulse", bridge);
