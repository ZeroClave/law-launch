'use strict';
const {contextBridge, ipcRenderer} = require('electron');
if (process.isMainFrame) {
  contextBridge.exposeInMainWorld('zeroClave', {
    detect: (id, text) => ipcRenderer.invoke('zc:detect', id, text),
    cancel: id => ipcRenderer.send('zc:cancel', id)
  });
}
