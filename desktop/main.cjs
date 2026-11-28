const path = require('node:path')
const { app, BrowserWindow, Menu, session } = require('electron')

let mainWindow

function openStudio() {
  mainWindow = new BrowserWindow({
    width: 1180, height: 800, minWidth: 640, minHeight: 420,
    backgroundColor: '#172329',
    icon: path.join(__dirname, 'studio.ico'),
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
  })
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  mainWindow.webContents.on('will-navigate', event => event.preventDefault())
  mainWindow.once('ready-to-show', () => {
    if (!app.commandLine.hasSwitch('headless')) mainWindow.show()
  })
  mainWindow.on('closed', () => { mainWindow = null })
  mainWindow.loadFile(path.join(__dirname, 'index.html'))
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null)
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  session.defaultSession.on('will-download', (_event, item) => {
    item.setSaveDialogOptions({
      title: 'Сохранить 3D-просмотр', defaultPath: item.getFilename(),
      filters: [{ name: 'Автономный 3D-просмотр', extensions: ['html'] }]
    })
  })
  openStudio()
})
app.on('window-all-closed', () => app.quit())
