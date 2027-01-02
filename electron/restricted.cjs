// Chromium refuses some folders (AppData, system folders) to the File System Access API. Unanswered,
// the page only gets the same AbortError as a cancelled picker, so nothing appears to happen: say why,
// and offer the picker again. Access to the refused path is never granted.

const TEXT = {
  en: {
    message: 'This location cannot be used',
    detail: (path) => `${path}\n\nThe system protects it, like AppData or the home folder itself. Choose a place outside protected locations.`,
    buttons: ['Choose another', 'Cancel'],
  },
  th: {
    message: 'ใช้ตำแหน่งนี้ไม่ได้',
    detail: (path) => `${path}\n\nระบบป้องกันตำแหน่งนี้ไว้ เช่น AppData หรือตัวโฟลเดอร์ผู้ใช้ ให้เลือกที่อื่นที่ไม่ถูกป้องกัน`,
    buttons: ['เลือกใหม่', 'ยกเลิก'],
  },
}

/** The app's language is kept by the page (`<html lang>`), not by the shell. */
async function textFor(webContents) {
  if (!webContents) return TEXT.en
  try {
    const lang = await webContents.executeJavaScript('document.documentElement.lang')
    return TEXT[lang] ?? TEXT.en
  } catch (error) {
    console.error('Could not read the app language', error)
    return TEXT.en
  }
}

/** Answer Electron's `file-system-access-restricted` event. */
async function answerRestricted({ dialog, windowOf }, details, callback) {
  let action = 'deny'
  try {
    const text = await textFor(details.webContents)
    const options = {
      type: 'warning',
      message: text.message,
      detail: text.detail(details.path),
      buttons: text.buttons,
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    }
    const window = details.webContents ? windowOf(details.webContents) : null
    const { response } = await (window ? dialog.showMessageBox(window, options) : dialog.showMessageBox(options))
    if (response === 0) action = 'tryAgain'
  } catch (error) {
    console.error('Could not explain the refused folder', error)
  }
  callback(action)
}

module.exports = { answerRestricted }
