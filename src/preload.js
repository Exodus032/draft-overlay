'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('draft', {
  onView: (fn) => ipcRenderer.on('view', (_, view) => fn(view)),
  setRole: (role) => ipcRenderer.send('role', role),
  setLane: (id) => ipcRenderer.send('lane', id),
  refresh: () => ipcRenderer.send('refresh'),
  setHeight: (px) => ipcRenderer.send('height', px),
  openHome: () => ipcRenderer.send('home'),
  setPreview: (on) => ipcRenderer.send('preview', on),
  setAccount: (account) => ipcRenderer.invoke('account', account),
});
