const remoteMain = require('@electron/remote/main')
remoteMain.initialize()

// Requirements
const { app, BrowserWindow, clipboard, ipcMain, Menu, safeStorage, shell } = require('electron')
const autoUpdater                       = require('electron-updater').autoUpdater
const ejse                              = require('ejs-electron')
const isDev                             = require('./app/assets/js/isdev')
const path                              = require('path')
const semver                            = require('semver')
const { pathToFileURL }                 = require('url')
const { AZURE_CLIENT_ID, MSFT_OPCODE, MSFT_REPLY_TYPE, MSFT_ERROR, SHELL_OPCODE } = require('./app/assets/js/ipcconstants')
const LangLoader                        = require('./app/assets/js/langloader')

// Setup Lang
LangLoader.setupLanguage()

// Setup auto updater.
function initAutoUpdater(event, data) {

    if(data){
        autoUpdater.allowPrerelease = true
    } else {
        // Defaults to true if application version contains prerelease components (e.g. 0.12.1-alpha.1)
        // autoUpdater.allowPrerelease = true
    }
    
    if(isDev){
        autoUpdater.autoInstallOnAppQuit = false
        autoUpdater.updateConfigPath = path.join(__dirname, 'dev-app-update.yml')
    }
    if(process.platform === 'darwin'){
        autoUpdater.autoDownload = false
    }
    autoUpdater.on('update-available', (info) => {
        event.sender.send('autoUpdateNotification', 'update-available', info)
    })
    autoUpdater.on('download-progress', (progress) => {
        event.sender.send('autoUpdateNotification', 'download-progress', { percent: progress.percent })
    })
    autoUpdater.on('update-downloaded', (info) => {
        event.sender.send('autoUpdateNotification', 'update-downloaded', info)
    })
    autoUpdater.on('update-not-available', (info) => {
        event.sender.send('autoUpdateNotification', 'update-not-available', info)
    })
    autoUpdater.on('checking-for-update', () => {
        event.sender.send('autoUpdateNotification', 'checking-for-update')
    })
    autoUpdater.on('error', (err) => {
        event.sender.send('autoUpdateNotification', 'realerror', err)
    }) 
}

/*
 * Cifrado de los tokens de las cuentas (configmanager.js los guarda cifrados en
 * config.json). safeStorage usa DPAPI en Windows: solo este usuario de Windows en
 * este equipo puede descifrarlos. Solo responde a la ventana principal.
 */
ipcMain.on('cifrado', (event, op, texto) => {
    try {
        if(win == null || event.sender !== win.webContents){
            event.returnValue = { ok: false }
            return
        }
        if(op === 'disponible'){
            // En Linux sin llavero, "basic_text" no protege nada: mejor seguir como antes.
            const basico = process.platform === 'linux' && safeStorage.getSelectedStorageBackend?.() === 'basic_text'
            event.returnValue = { ok: true, valor: safeStorage.isEncryptionAvailable() && !basico }
        } else if(op === 'cifrar'){
            event.returnValue = { ok: true, valor: safeStorage.encryptString(String(texto)).toString('base64') }
        } else if(op === 'descifrar'){
            event.returnValue = { ok: true, valor: safeStorage.decryptString(Buffer.from(String(texto), 'base64')) }
        } else {
            event.returnValue = { ok: false }
        }
    } catch(_err) {
        event.returnValue = { ok: false }
    }
})

// Open channel to listen for update actions.
ipcMain.on('autoUpdateAction', (event, arg, data) => {
    switch(arg){
        case 'initAutoUpdater':
            console.log('Initializing auto updater.')
            initAutoUpdater(event, data)
            event.sender.send('autoUpdateNotification', 'ready')
            break
        case 'checkForUpdate':
            autoUpdater.checkForUpdates()
                .catch(err => {
                    event.sender.send('autoUpdateNotification', 'realerror', err)
                })
            break
        case 'allowPrereleaseChange':
            if(!data){
                const preRelComp = semver.prerelease(app.getVersion())
                if(preRelComp != null && preRelComp.length > 0){
                    autoUpdater.allowPrerelease = true
                } else {
                    autoUpdater.allowPrerelease = data
                }
            } else {
                autoUpdater.allowPrerelease = data
            }
            break
        case 'installUpdateNow':
            // Instalación silenciosa y el launcher se vuelve a abrir solo.
            autoUpdater.quitAndInstall(true, true)
            break
        default:
            console.log('Unknown argument', arg)
            break
    }
})
// Redirect distribution index event from preloader to renderer.
ipcMain.on('distributionIndexDone', (event, res) => {
    event.sender.send('distributionIndexDone', res)
})

// --- Consola del juego ---
// La ventana principal manda las líneas ya limpias (sin tokens); aquí solo se
// reenvían a una ventana por juego, que sigue abierta si el juego se cae.
/** @type {Map<number, {win: BrowserWindow, cargada: boolean, cola: Array, carpetaLogs: string|null}>} */
const consolas = new Map()
const reportesConsola = new Map()
let siguienteReporte = 1

function aConsola(sid, canal, datos){
    const c = consolas.get(sid)
    if(c == null || c.win.isDestroyed()){
        return
    }
    if(c.cargada){
        c.win.webContents.send(canal, datos)
    } else {
        c.cola.push([canal, datos])
    }
}

function desdeVentanaPrincipal(event){
    return win != null && !win.isDestroyed() && event.sender === win.webContents
}

/** La consola que mandó el mensaje (o null si no es una consola). */
function consolaDe(event){
    for(const [sid, c] of consolas){
        if(!c.win.isDestroyed() && c.win.webContents === event.sender){
            return { sid, c }
        }
    }
    return null
}

function abrirConsola(sid, titulo){
    // Una consola nueva se corre un poco respecto de la anterior, para que se vean las dos.
    const abiertas = [...consolas.values()].filter(c => !c.win.isDestroyed())
    const ultima = abiertas[abiertas.length - 1]?.win
    const pos = ultima ? { x: ultima.getBounds().x + 30, y: ultima.getBounds().y + 30 } : {}
    const c = {
        cargada: false,
        cola: [],
        carpetaLogs: null,
        win: new BrowserWindow({
            width: 980,
            height: 600,
            ...pos,
            minWidth: 640,
            minHeight: 360,
            icon: getPlatformIcon('potato/icono'),
            title: titulo,
            backgroundColor: '#1E221D',
            show: false,
            webPreferences: {
                preload: path.join(__dirname, 'app', 'assets', 'js', 'consolapreload.js'),
                contextIsolation: true,
                nodeIntegration: false,
                sandbox: true
            }
        })
    }
    consolas.set(sid, c)
    c.win.removeMenu()
    c.win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    c.win.webContents.on('will-navigate', e => e.preventDefault())
    c.win.webContents.once('did-finish-load', () => {
        c.cargada = true
        for(const [canal, datos] of c.cola){
            c.win.webContents.send(canal, datos)
        }
        c.cola = []
        c.win.showInactive()
    })
    c.win.on('closed', () => consolas.delete(sid))
    c.win.loadFile(path.join(__dirname, 'app', 'consola.html'))
    return c
}

function cerrarConsolas(){
    for(const c of consolas.values()){
        if(!c.win.isDestroyed()){
            c.win.close()
        }
    }
}

ipcMain.on('consola:inicio', (event, sid, datos) => {
    if(!desdeVentanaPrincipal(event) || !Number.isInteger(sid) || consolas.has(sid)){
        return
    }
    const titulo = `${datos?.textos?.ventana ?? 'Consola del juego'} · ${datos?.titulo ?? ''}`
    const c = abrirConsola(sid, titulo)
    c.carpetaLogs = typeof datos?.carpetaLogs === 'string' ? datos.carpetaLogs : null
    aConsola(sid, 'consola:inicio', { titulo: datos?.titulo ?? '', textos: datos?.textos ?? {} })
})

ipcMain.on('consola:lineas', (event, sid, lineas) => {
    if(desdeVentanaPrincipal(event) && Array.isArray(lineas)){
        aConsola(sid, 'consola:lineas', lineas)
    }
})

ipcMain.on('consola:fin', (event, sid, datos) => {
    if(desdeVentanaPrincipal(event)){
        aConsola(sid, 'consola:fin', { codigo: datos?.codigo ?? null })
    }
})

ipcMain.handle('consola:copiar', (event, texto) => {
    if(consolaDe(event) && typeof texto === 'string'){
        clipboard.writeText(texto)
        return true
    }
    return false
})

ipcMain.on('consola:abrirCarpeta', event => {
    // Solo la carpeta que mandó la ventana principal, nunca una que pida la consola.
    const origen = consolaDe(event)
    if(origen?.c.carpetaLogs){
        shell.openPath(origen.c.carpetaLogs)
    }
})

ipcMain.handle('consola:reportar', event => {
    const origen = consolaDe(event)
    if(origen == null || win == null || win.isDestroyed()){
        return { ok: false, motivo: 'red' }
    }
    const pedido = siguienteReporte++
    return new Promise(resolver => {
        const timer = setTimeout(() => {
            reportesConsola.delete(pedido)
            resolver({ ok: false, motivo: 'red' })
        }, 45000)
        reportesConsola.set(pedido, r => {
            clearTimeout(timer)
            reportesConsola.delete(pedido)
            resolver(r)
        })
        win.webContents.send('consola:pedirReporte', pedido, origen.sid)
    })
})

ipcMain.on('consola:resultadoReporte', (event, pedido, r) => {
    if(desdeVentanaPrincipal(event)){
        reportesConsola.get(pedido)?.(r)
    }
})

// Handle trash item.
ipcMain.handle(SHELL_OPCODE.TRASH_ITEM, async (event, ...args) => {
    try {
        await shell.trashItem(args[0])
        return {
            result: true
        }
    } catch(error) {
        return {
            result: false,
            error: error
        }
    }
})

// Disable hardware acceleration.
// https://electronjs.org/docs/tutorial/offscreen-rendering
app.disableHardwareAcceleration()


const REDIRECT_URI_PREFIX = 'https://login.microsoftonline.com/common/oauth2/nativeclient?'

// Microsoft Auth Login
let msftAuthWindow
let msftAuthSuccess
let msftAuthViewSuccess
let msftAuthViewOnClose
ipcMain.on(MSFT_OPCODE.OPEN_LOGIN, (ipcEvent, ...arguments_) => {
    if (msftAuthWindow) {
        ipcEvent.reply(MSFT_OPCODE.REPLY_LOGIN, MSFT_REPLY_TYPE.ERROR, MSFT_ERROR.ALREADY_OPEN, msftAuthViewOnClose)
        return
    }
    msftAuthSuccess = false
    msftAuthViewSuccess = arguments_[0]
    msftAuthViewOnClose = arguments_[1]
    msftAuthWindow = new BrowserWindow({
        title: LangLoader.queryJS('index.microsoftLoginTitle'),
        backgroundColor: '#222222',
        width: 520,
        height: 600,
        frame: true,
        icon: getPlatformIcon('potato/icono')
    })

    msftAuthWindow.on('closed', () => {
        msftAuthWindow = undefined
    })

    msftAuthWindow.on('close', () => {
        if(!msftAuthSuccess) {
            ipcEvent.reply(MSFT_OPCODE.REPLY_LOGIN, MSFT_REPLY_TYPE.ERROR, MSFT_ERROR.NOT_FINISHED, msftAuthViewOnClose)
        }
    })

    msftAuthWindow.webContents.on('did-navigate', (_, uri) => {
        if (uri.startsWith(REDIRECT_URI_PREFIX)) {
            let queryMap = {}
            
            new URL(uri).searchParams.forEach((v, k) => {
                queryMap[k] = v;
            });

            ipcEvent.reply(MSFT_OPCODE.REPLY_LOGIN, MSFT_REPLY_TYPE.SUCCESS, queryMap, msftAuthViewSuccess)

            msftAuthSuccess = true
            msftAuthWindow.close()
            msftAuthWindow = null
        }
    })

    msftAuthWindow.removeMenu()
    msftAuthWindow.loadURL(`https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize?prompt=select_account&client_id=${AZURE_CLIENT_ID}&response_type=code&scope=XboxLive.signin%20offline_access&redirect_uri=https://login.microsoftonline.com/common/oauth2/nativeclient`)
})

// Microsoft Auth Logout
let msftLogoutWindow
let msftLogoutSuccess
let msftLogoutSuccessSent
ipcMain.on(MSFT_OPCODE.OPEN_LOGOUT, (ipcEvent, uuid, isLastAccount) => {
    if (msftLogoutWindow) {
        ipcEvent.reply(MSFT_OPCODE.REPLY_LOGOUT, MSFT_REPLY_TYPE.ERROR, MSFT_ERROR.ALREADY_OPEN)
        return
    }

    msftLogoutSuccess = false
    msftLogoutSuccessSent = false
    msftLogoutWindow = new BrowserWindow({
        title: LangLoader.queryJS('index.microsoftLogoutTitle'),
        backgroundColor: '#222222',
        width: 520,
        height: 600,
        frame: true,
        icon: getPlatformIcon('potato/icono')
    })

    msftLogoutWindow.on('closed', () => {
        msftLogoutWindow = undefined
    })

    msftLogoutWindow.on('close', () => {
        if(!msftLogoutSuccess) {
            ipcEvent.reply(MSFT_OPCODE.REPLY_LOGOUT, MSFT_REPLY_TYPE.ERROR, MSFT_ERROR.NOT_FINISHED)
        } else if(!msftLogoutSuccessSent) {
            msftLogoutSuccessSent = true
            ipcEvent.reply(MSFT_OPCODE.REPLY_LOGOUT, MSFT_REPLY_TYPE.SUCCESS, uuid, isLastAccount)
        }
    })
    
    msftLogoutWindow.webContents.on('did-navigate', (_, uri) => {
        if(uri.startsWith('https://login.microsoftonline.com/common/oauth2/v2.0/logoutsession')) {
            msftLogoutSuccess = true
            setTimeout(() => {
                if(!msftLogoutSuccessSent) {
                    msftLogoutSuccessSent = true
                    ipcEvent.reply(MSFT_OPCODE.REPLY_LOGOUT, MSFT_REPLY_TYPE.SUCCESS, uuid, isLastAccount)
                }

                if(msftLogoutWindow) {
                    msftLogoutWindow.close()
                    msftLogoutWindow = null
                }
            }, 5000)
        }
    })
    
    msftLogoutWindow.removeMenu()
    msftLogoutWindow.loadURL('https://login.microsoftonline.com/common/oauth2/v2.0/logout')
})

// Keep a global reference of the window object, if you don't, the window will
// be closed automatically when the JavaScript object is garbage collected.
let win

function createWindow() {

    win = new BrowserWindow({
        width: 1200,
        height: 720,
        minWidth: 980,
        minHeight: 600,
        icon: getPlatformIcon('potato/icono'),
        frame: false,
        webPreferences: {
            preload: path.join(__dirname, 'app', 'assets', 'js', 'preloader.js'),
            nodeIntegration: true,
            contextIsolation: false
        },
        backgroundColor: '#2C312A'
    })
    remoteMain.enable(win.webContents)

    // La ventana principal tiene acceso a Node: nunca debe cargar otra página.
    // Los enlaces https se abren en el navegador; todo lo demás se niega.
    const urlApp = pathToFileURL(path.join(__dirname, 'app', 'app.ejs')).toString()
    const abrirAfuera = url => {
        try {
            if(new URL(url).protocol === 'https:'){
                shell.openExternal(url)
            }
        } catch(_err) {
            // URL inválida: se ignora.
        }
    }
    win.webContents.setWindowOpenHandler(({ url }) => {
        abrirAfuera(url)
        return { action: 'deny' }
    })
    win.webContents.on('will-navigate', (e, url) => {
        if(url.split('#')[0] !== urlApp){
            e.preventDefault()
            abrirAfuera(url)
        }
    })
    win.webContents.on('will-attach-webview', e => e.preventDefault())

    const data = {
        lang: (str, placeHolders) => LangLoader.queryEJS(str, placeHolders)
    }
    Object.entries(data).forEach(([key, val]) => ejse.data(key, val))

    win.loadURL(pathToFileURL(path.join(__dirname, 'app', 'app.ejs')).toString())

    /*win.once('ready-to-show', () => {
        win.show()
    })*/

    win.removeMenu()

    win.resizable = true

    win.on('closed', () => {
        win = null
        cerrarConsolas()
    })
}

function createMenu() {
    
    if(process.platform === 'darwin') {

        // Extend default included application menu to continue support for quit keyboard shortcut
        let applicationSubMenu = {
            label: 'Application',
            submenu: [{
                label: 'About Application',
                selector: 'orderFrontStandardAboutPanel:'
            }, {
                type: 'separator'
            }, {
                label: 'Quit',
                accelerator: 'Command+Q',
                click: () => {
                    app.quit()
                }
            }]
        }

        // New edit menu adds support for text-editing keyboard shortcuts
        let editSubMenu = {
            label: 'Edit',
            submenu: [{
                label: 'Undo',
                accelerator: 'CmdOrCtrl+Z',
                selector: 'undo:'
            }, {
                label: 'Redo',
                accelerator: 'Shift+CmdOrCtrl+Z',
                selector: 'redo:'
            }, {
                type: 'separator'
            }, {
                label: 'Cut',
                accelerator: 'CmdOrCtrl+X',
                selector: 'cut:'
            }, {
                label: 'Copy',
                accelerator: 'CmdOrCtrl+C',
                selector: 'copy:'
            }, {
                label: 'Paste',
                accelerator: 'CmdOrCtrl+V',
                selector: 'paste:'
            }, {
                label: 'Select All',
                accelerator: 'CmdOrCtrl+A',
                selector: 'selectAll:'
            }]
        }

        // Bundle submenus into a single template and build a menu object with it
        let menuTemplate = [applicationSubMenu, editSubMenu]
        let menuObject = Menu.buildFromTemplate(menuTemplate)

        // Assign it to the application
        Menu.setApplicationMenu(menuObject)

    }

}

function getPlatformIcon(filename){
    let ext
    switch(process.platform) {
        case 'win32':
            ext = 'ico'
            break
        case 'darwin':
        case 'linux':
        default:
            ext = 'png'
            break
    }

    return path.join(__dirname, 'app', 'assets', 'images', `${filename}.${ext}`)
}

app.on('ready', createWindow)
app.on('ready', createMenu)

app.on('window-all-closed', () => {
    // On macOS it is common for applications and their menu bar
    // to stay active until the user quits explicitly with Cmd + Q
    if (process.platform !== 'darwin') {
        app.quit()
    }
})

app.on('activate', () => {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (win === null) {
        createWindow()
    }
})
