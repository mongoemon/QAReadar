// What the page gets from the desktop shell: send an HTTP request (or cancel it), and ask where a file lives on disk.
const { contextBridge, ipcRenderer, webUtils } = require('electron')

contextBridge.exposeInMainWorld('qaDesktop', {
  http: (id, request) => ipcRenderer.invoke('http:send', id, request),
  abort: (id) => ipcRenderer.send('http:abort', id),
  /** Full path of a File that is backed by a file on disk; '' when it is not. */
  pathOf: (file) => webUtils.getPathForFile(file),
})
