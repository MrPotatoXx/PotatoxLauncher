/**
 * Preparación del lanzamiento: Java (buscar y descargar), juego abierto y Forge.
 * Parte de landing.js (se carga justo después, comparte su ámbito global).
 */

/**
 * Asynchronously scan the system for valid Java installations.
 *
 * If none is found, the required Java is downloaded into the launcher's data
 * directory without asking: it does not install anything system-wide.
 *
 * @param {boolean} launchAfter Whether we should begin to launch after scanning.
 * @param {boolean} allowDownload Whether Java may be downloaded if none is found.
 */
async function asyncSystemScan(effectiveJavaOptions, launchAfter = true, allowDownload = true){

    setLaunchDetails(Lang.queryJS('landing.systemScan.checking'))
    toggleLaunchArea(true)
    setLaunchPercentage(0, 100)

    const jvmDetails = await discoverBestJvmInstallation(
        ConfigManager.getDataDirectory(),
        effectiveJavaOptions.supported
    )

    if(jvmDetails == null) {
        if(!allowDownload) {
            // Se descargó, pero no aparece como válido.
            showJavaDownloadFailure(effectiveJavaOptions, launchAfter)
            return
        }
        loggerLanding.info(`No compatible Java found, downloading Java ${effectiveJavaOptions.suggestedMajor}.`)
        try {
            await downloadJava(effectiveJavaOptions)
        } catch(err) {
            loggerLanding.error('Unhandled error in Java Download', err)
            remote.getCurrentWindow().setProgressBar(-1)
            showJavaDownloadFailure(effectiveJavaOptions, launchAfter)
            return
        }
        await asyncSystemScan(effectiveJavaOptions, launchAfter, false)
    } else {
        // Java installation found, use this to launch the game.
        const javaExec = javaExecFromRoot(jvmDetails.path)
        ConfigManager.setJavaExecutable(idLanzamiento, javaExec)
        ConfigManager.save()

        if(launchAfter){
            await alTenerJava()
        }
    }

}

/**
 * Tell the player that Java could not be downloaded, and offer to retry.
 *
 * @param {Object} effectiveJavaOptions The server's Java options.
 * @param {boolean} launchAfter Whether to launch after a successful retry.
 */
function showJavaDownloadFailure(effectiveJavaOptions, launchAfter){
    setOverlayContent(
        Lang.queryJS('landing.systemScan.javaDownloadFailureTitle'),
        Lang.queryJS('landing.systemScan.javaDownloadFailureText', { 'major': effectiveJavaOptions.suggestedMajor }),
        Lang.queryJS('landing.systemScan.javaDownloadRetry'),
        Lang.queryJS('landing.systemScan.javaDownloadCancel')
    )
    if(typeof ofrecerReporte === 'function'){
        ofrecerReporte({
            id: idLanzamiento,
            titulo: Lang.queryJS('landing.systemScan.javaDownloadFailureTitle'),
            mensaje: Lang.queryJS('landing.systemScan.javaDownloadFailureText', { 'major': effectiveJavaOptions.suggestedMajor }),
            java: `No se pudo bajar Java ${effectiveJavaOptions.suggestedMajor} (${effectiveJavaOptions.distribution ?? 'distribución por defecto'})`
        })
    }
    setOverlayHandler(() => {
        toggleOverlay(false)
        asyncSystemScan(effectiveJavaOptions, launchAfter)
    })
    setDismissHandler(() => {
        toggleOverlay(false)
        toggleLaunchArea(false)
    })
    toggleOverlay(true, true)
}

/**
 * Distribuciones de Java a probar, en orden: la pedida y después la otra.
 * Así, si Adoptium (Temurin) o Corretto está caído, se baja de la otra.
 *
 * @param {string} pedida La distribución de javaOptions (puede venir vacía).
 * @returns {string[]}
 */
function distribucionesJava(pedida) {
    const primera = (pedida || (process.platform === 'darwin' ? 'CORRETTO' : 'TEMURIN')).toUpperCase()
    const todas = ['TEMURIN', 'CORRETTO']
    return [primera, ...todas.filter(d => d !== primera)]
}

/**
 * Busca y descarga el JDK de una distribución.
 *
 * @returns {Promise<Object>} El asset descargado.
 */
async function descargarJdkDe(distribucion, major) {
    const asset = await latestOpenJDK(major, ConfigManager.getDataDirectory(), distribucion)

    if(asset == null) {
        throw new Error(Lang.queryJS('landing.downloadJava.findJdkFailure'))
    }

    setLaunchDetails(Lang.queryJS('landing.downloadJava.downloadingJava', { 'major': major }))
    let received = 0
    await downloadFile(asset.url, asset.path, ({ transferred }) => {
        received = transferred
        setDownloadPercentage(Math.trunc((transferred/asset.size)*100))
    })
    setDownloadPercentage(100)

    if(received != asset.size) {
        loggerLanding.warn(`Java Download: Expected ${asset.size} bytes but received ${received}`)
    }
    // Siempre se compara el hash (antes solo si el tamaño no coincidía).
    if(asset.hash && !await validateLocalFile(asset.path, asset.algo, asset.hash)) {
        loggerLanding.error(`Hashes do not match, ${asset.id} may be corrupted.`)
        throw new Error(Lang.queryJS('landing.downloadJava.javaDownloadCorruptedError'))
    }

    return asset
}

async function downloadJava(effectiveJavaOptions) {

    setLaunchDetails(Lang.queryJS('landing.systemScan.javaDownloadPrepare'))

    const major = effectiveJavaOptions.suggestedMajor
    let asset = null
    let ultimoError = null
    for(const distribucion of distribucionesJava(effectiveJavaOptions.distribution)) {
        try {
            asset = await descargarJdkDe(distribucion, major)
            break
        } catch(err) {
            ultimoError = err
            loggerLanding.warn(`No se pudo bajar Java ${major} de ${distribucion}, probando la siguiente.`, err)
            setLaunchDetails(Lang.queryJS('landing.systemScan.javaDownloadPrepare'))
        }
    }
    if(asset == null) {
        throw ultimoError
    }

    // Extract
    // Show installing progress bar.
    remote.getCurrentWindow().setProgressBar(2)

    // Wait for extration to complete.
    const eLStr = Lang.queryJS('landing.downloadJava.extractingJava')
    let dotStr = ''
    setLaunchDetails(eLStr)
    const extractListener = setInterval(() => {
        if(dotStr.length >= 3){
            dotStr = ''
        } else {
            dotStr += '.'
        }
        setLaunchDetails(eLStr + dotStr)
    }, 750)

    let newJavaExec
    try {
        newJavaExec = await extractJdk(asset.path)
    } finally {
        clearInterval(extractListener)
        // Extraction complete, remove the loading from the OS progress bar.
        remote.getCurrentWindow().setProgressBar(-1)
    }

    // Extraction completed successfully.
    ConfigManager.setJavaExecutable(idLanzamiento, newJavaExec)
    ConfigManager.save()

    setLaunchDetails(Lang.queryJS('landing.downloadJava.javaInstalled'))

}

/**
 * Juegos abiertos ahora (puede haber más de uno: por ejemplo, un mundo creativo
 * mientras se juega en un servidor). El editor de ajustes no guarda en sus carpetas.
 *
 * @type {Map<ChildProcess, {id: string, nombre: string, carpeta: string, desde: number}>}
 */
const juegosAbiertos = new Map()

/** El launcher se minimizó al abrir un juego (vuelve cuando se cierran todos). */
let minimizadoPorJuego = false

/** Ajustes → "Al abrir el juego": minimizar (por defecto), cerrar o dejarlo abierto. */
function alAbrirJuego(){
    const ventana = remote.getCurrentWindow()
    const modo = ConfigManager.getAlJugar()
    // Cerrar solo si el juego va separado: si no, cerrar el launcher lo cerraría.
    if(modo === 'cerrar' && ConfigManager.getLaunchDetached()){
        LoggerUtil.getLogger('LaunchSuite').info('Juego abierto: se cierra el launcher (Ajustes → Al abrir el juego).')
        setTimeout(() => ventana.close(), 1500)
        return
    }
    if(modo !== 'nada' && !ventana.isMinimized()){
        ventana.minimize()
        minimizadoPorJuego = true
    }
}

/** Cuando se cierra el último juego, el launcher vuelve si se había minimizado. */
function alCerrarJuego(){
    if(minimizadoPorJuego && juegosAbiertos.size === 0){
        minimizadoPorJuego = false
        const ventana = remote.getCurrentWindow()
        if(ventana.isMinimized()){
            ventana.restore()
        }
    }
}

/** ¿Hay un juego abierto en esa carpeta? */
function juegoAbiertoEnCarpeta(carpeta){
    const a = path.resolve(carpeta).toLowerCase()
    for(const j of juegosAbiertos.values()){
        if(path.resolve(j.carpeta).toLowerCase() === a){
            return true
        }
    }
    return false
}
// Joined server regex
// Change this if your server uses something different.
const GAME_JOINED_REGEX = /\[.+\]: Sound engine started/
const GAME_LAUNCH_REGEX = /^\[.+\]: (?:MinecraftForge .+ Initialized|ModLauncher .+ starting: .+|Loading Minecraft .+ with Fabric Loader .+|Backend library: LWJGL .+)$/
const MIN_LINGER = 5000

/**
 * Genera en el PC del jugador los jars de cliente que Forge busca en libraries/
 * (client srg, slim y extra de Minecraft, y forge client) corriendo el instalador
 * oficial de Forge. Asi el distro no tiene que incluir codigo de Mojang.
 *
 * Solo aplica a servidores con ForgeHosted y Minecraft 1.13 o superior.
 *
 * @param {Object} serv El servidor seleccionado (HeliosServer).
 * @param {Object} modLoaderData El version manifest de Forge.
 */
async function ensureForgeInstalled(serv, modLoaderData) {
    const fs = require('fs-extra')
    const loggerForge = LoggerUtil.getLogger('ForgeInstaller')

    const forgeModule = serv.modules.find(m => m.rawModule.type === Type.ForgeHosted)
    if(forgeModule == null) {
        return
    }
    const mcVersion = serv.rawServer.minecraftVersion
    const [mcMajor, mcMinor] = mcVersion.split('.').map(Number)
    if(mcMajor < 1 || (mcMajor === 1 && mcMinor < 13)) {
        return
    }

    const displayableError = (message) => {
        const err = new Error(message)
        err.displayable = message
        return err
    }

    const gameArgs = (modLoaderData.arguments && modLoaderData.arguments.game) || []
    const argValue = (name) => {
        const i = gameArgs.indexOf(name)
        return i > -1 ? gameArgs[i + 1] : null
    }
    const mcpVersion = argValue('--fml.mcpVersion')
    const moduleVersion = forgeModule.getMavenComponents().version
    const forgeVersion = moduleVersion.startsWith(`${mcVersion}-`)
        ? moduleVersion.substring(mcVersion.length + 1)
        : argValue('--fml.forgeVersion')
    if(mcpVersion == null || forgeVersion == null) {
        throw displayableError(Lang.queryJS('landing.forge.versionUnknown'))
    }

    const commonDir = ConfigManager.getCommonDirectory()
    const libDir = path.join(commonDir, 'libraries')
    const mcpId = `${mcVersion}-${mcpVersion}`
    const forgeId = `${mcVersion}-${forgeVersion}`
    const requiredFiles = [
        path.join('net', 'minecraft', 'client', mcpId, `client-${mcpId}-srg.jar`),
        path.join('net', 'minecraft', 'client', mcpId, `client-${mcpId}-slim.jar`),
        path.join('net', 'minecraft', 'client', mcpId, `client-${mcpId}-extra.jar`),
        path.join('net', 'minecraftforge', 'forge', forgeId, `forge-${forgeId}-client.jar`)
    ]
    const findMissing = async () => {
        const exists = await Promise.all(requiredFiles.map(f => fs.pathExists(path.join(libDir, f))))
        return requiredFiles.filter((_, i) => !exists[i])
    }

    let missing = await findMissing()
    if(missing.length === 0) {
        loggerForge.info(`Forge ${forgeId} already installed.`)
        return
    }
    loggerForge.info(`Missing Forge files, running installer for ${forgeId}:`, missing)

    setLaunchDetails(Lang.queryJS('landing.forge.preparing'))
    const start = Date.now()
    const installerUrl = `https://maven.minecraftforge.net/net/minecraftforge/forge/${forgeId}/forge-${forgeId}-installer.jar`

    // Mismo camino que las instancias propias con Forge o NeoForge (instaladorforge.js).
    const InstaladorForge = require('./assets/js/instaladorforge')
    const { ruta, carpeta } = await InstaladorForge.bajarInstalador(installerUrl)
    try {
        await InstaladorForge.correrInstalador({
            instalador: ruta,
            carpeta,
            java: ConfigManager.getJavaExecutable(serv.rawServer.id)
        })
    } finally {
        await fs.remove(carpeta)
    }

    missing = await findMissing()
    if(missing.length > 0) {
        loggerForge.error('Forge installer finished but files are still missing:', missing)
        throw displayableError(Lang.queryJS('landing.forge.stillMissing', { files: missing.map(HtmlSeguro.escapar).join('<br>') }))
    }
    loggerForge.info(`Forge ${forgeId} installed in ${((Date.now() - start) / 1000).toFixed(1)}s.`)
}
