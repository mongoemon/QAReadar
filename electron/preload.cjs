// The only thing the page gets from the desktop shell: send an HTTP request, or cancel it.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('qaDesktop', {
  http: (id, request) => ipcRenderer.invoke('http:send', id, request),
  abort: (id) => ipcRenderer.send('http:abort', id),
})
