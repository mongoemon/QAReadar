// Desktop shell for QAReadar: loads the Vite build (dist/) in a native window.
// The web app is unchanged — everything it needs (localStorage, clipboard,
// File System Access API) works the same inside Electron.
const { app, BrowserWindow, Menu, ipcMain, session, shell } = require('electron')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { registerHttp } = require('./http.cjs')

const isMac = process.platform === 'darwin'
const APP_FILE = path.join(__dirname, '..', 'dist', 'index.html')

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 720,
    minHeight: 480,
    title: 'QAReadar',
    backgroundColor: '#1b1b1f',
    autoHideMenuBar: !isMac,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  })

  win.loadFile(APP_FILE)

  // Links leave the app and open in the default browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== win.webContents.getURL()) {
      event.preventDefault()
      if (/^https?:/i.test(url)) shell.openExternal(url)
    }
  })
}

// A small menu: the app has its own shortcut system, so only keep what the OS
// needs (macOS requires an Edit menu for Cmd+C/V/X/A/Z to work).
function buildMenu() {
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

/** Versions up to 1.7.1 registered a service worker on file://, which then blocked the next launch. */
async function removeServiceWorkers() {
  try {
    // Documents and settings (localStorage, IndexedDB) are not touched.
    await session.defaultSession.clearStorageData({ storages: ['serviceworkers', 'cachestorage'] })
  } catch (error) {
    console.error('Could not remove old service workers', error)
  }
}

app.whenReady().then(async () => {
  await removeServiceWorkers()
  registerHttp(ipcMain, pathToFileURL(APP_FILE).href)
  buildMenu()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (!isMac) app.quit()
})
