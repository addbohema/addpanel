const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('panelDesktop', {
  googleSignIn: (type) => ipcRenderer.invoke('panel-add:google-sign-in', type),
});
