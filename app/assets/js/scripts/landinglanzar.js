/**
 * Descargar, verificar y lanzar el juego (dlAsync, verificarArchivos, lanzarProceso).
 * Parte de landing.js (se carga después de landingimportar.js, comparte su ámbito global).
 */

async function dlAsync(login = true) {

    // Login parameter is temporary for debug purposes. Allows testing the validation/downloads without
    // launching the game.

    const loggerLaunchSuite = LoggerUtil.getLogger('LaunchSuite')

    setLaunchDetails(Lang.queryJS('landing.dlAsync.loadingServerInfo'))

    let distro

    try {
        distro = await DistroAPI.refreshDistributionOrFallback()
        onDistroRefresh(distro)
    } catch(err) {
        loggerLaunchSuite.error('Unable to refresh distribution index.', err)
        showLaunchFailure(Lang.queryJS('landing.dlAsync.fatalError'), Lang.queryJS('landing.dlAsync.unableToLoadDistributionIndex'))
        return
    }

    const serv = distro.getServerById(ConfigManager.getSelectedServer())

    if(login) {
        if(ConfigManager.getSelectedAccount() == null){
            loggerLanding.error('You must be logged into an account.')
            return
        }
    }

    setLaunchDetails(Lang.queryJS('landing.dlAsync.pleaseWait'))
    toggleLaunchArea(true)
    setLaunchPercentage(0, 100)

    const fullRepairModule = new FullRepair(
        ConfigManager.getCommonDirectory(),
        ConfigManager.getInstanceDirectory(),
        ConfigManager.getLauncherDirectory(),
        ConfigManager.getSelectedServer(),
        DistroAPI.isDevMode()
    )

    fullRepairModule.spawnReceiver()
    cancelable(() => fullRepairModule.childProcess.kill())

    fullRepairModule.childProcess.on('error', (err) => {
        loggerLaunchSuite.error('Error during launch', err)
        showLaunchFailure(Lang.queryJS('landing.dlAsync.errorDuringLaunchTitle'), Lang.queryJS('landing.dlAsync.errorDuringLaunchText'), err)
    })
    fullRepairModule.childProcess.on('close', (code, _signal) => {
        if(code !== 0){
            loggerLaunchSuite.error(`Full Repair Module exited with code ${code}, assuming error.`)
            showLaunchFailure(Lang.queryJS('landing.dlAsync.errorDuringLaunchTitle'), Lang.queryJS('landing.dlAsync.seeConsoleForDetails'))
        }
    })

    loggerLaunchSuite.info('Validating files.')
    setLaunchDetails(Lang.queryJS('landing.dlAsync.validatingFileIntegrity'))
    let invalidFileCount = 0
    try {
        invalidFileCount = await fullRepairModule.verifyFiles(percent => {
            setLaunchPercentage(percent)
        })
        setLaunchPercentage(100)
    } catch (err) {
        loggerLaunchSuite.error('Error during file validation.', err)
        showLaunchFailure(Lang.queryJS('landing.dlAsync.errorDuringFileVerificationTitle'), err.displayable || Lang.queryJS('landing.dlAsync.seeConsoleForDetails'), err)
        return
    }
    

    if(invalidFileCount > 0) {
        loggerLaunchSuite.info('Downloading files.')
        setLaunchDetails(Lang.queryJS('landing.dlAsync.downloadingFiles'))
        setLaunchPercentage(0)
        try {
            await fullRepairModule.download(percent => {
                setDownloadPercentage(percent)
            })
            setDownloadPercentage(100)
        } catch(err) {
            loggerLaunchSuite.error('Error during file download.', err)
            showLaunchFailure(Lang.queryJS('landing.dlAsync.errorDuringFileDownloadTitle'), err.displayable || Lang.queryJS('landing.dlAsync.seeConsoleForDetails'), err)
            return
        }
    } else {
        loggerLaunchSuite.info('No invalid files, skipping download.')
    }

    // Remove download bar.
    remote.getCurrentWindow().setProgressBar(-1)

    fullRepairModule.destroyReceiver()

    setLaunchDetails(Lang.queryJS('landing.dlAsync.preparingToLaunch'))

    const mojangIndexProcessor = new MojangIndexProcessor(
        ConfigManager.getCommonDirectory(),
        serv.rawServer.minecraftVersion)
    const distributionIndexProcessor = new DistributionIndexProcessor(
        ConfigManager.getCommonDirectory(),
        distro,
        serv.rawServer.id
    )

    // Un servidor Vanilla (sin Forge ni Fabric) no tiene perfil de loader: se lanza como Vanilla.
    const tieneLoader = serv.modules.some(m => [Type.ForgeHosted, Type.Forge, Type.Fabric].includes(m.rawModule.type))
    const modLoaderData = tieneLoader ? await distributionIndexProcessor.loadModLoaderVersionJson(serv) : null
    const versionData = await mojangIndexProcessor.getVersionJson()

    try {
        await ensureForgeInstalled(serv, modLoaderData)
    } catch(err) {
        loggerLaunchSuite.error('Error while preparing Forge.', err)
        showLaunchFailure(Lang.queryJS('landing.forge.failureTitle'), err.displayable || Lang.queryJS('landing.dlAsync.seeConsoleForDetails'), err)
        return
    }
    setLaunchDetails(Lang.queryJS('landing.dlAsync.preparingToLaunch'))

    if(login) {
        await offerMinecraftImport(serv)
        await lanzarProceso(serv, versionData, modLoaderData, distro)
    }
    return { reparados: invalidFileCount }
}

/**
 * "Verificar archivos": revisa los archivos del juego y vuelve a bajar los que
 * estén dañados o falten, sin abrir Minecraft. Solo toca archivos del juego
 * (librerías, assets, mods del servidor): mundos, capturas y ajustes no.
 */
async function verificarArchivos(tipo, id){
    if(document.body.hasAttribute('lanzando') || document.body.hasAttribute('actualizacionObligatoria')){
        return
    }
    const carpeta = tipo === 'instancia' ? Instancias.carpeta(id) : path.join(ConfigManager.getInstanceDirectory(), id)
    if(juegoAbiertoEnCarpeta(carpeta)){
        await preguntarAntesDeJugar(Lang.queryJS('inicio.verificar.abiertoTitulo'), Lang.queryJS('inicio.verificar.abiertoTexto'), Lang.queryJS('inicio.verificar.entendido'))
        return
    }
    empezarLanzamiento()
    let fallo = false
    let resultado = null
    try {
        if(tipo === 'servidor'){
            if(ConfigManager.getSelectedServer() !== id){
                updateSelectedServer((await DistroAPI.getDistribution()).getServerById(id))
            }
            resultado = await dlAsync(false)
            fallo = resultado == null
        } else {
            const inst = Instancias.obtener(id)
            setLaunchDetails(Lang.queryJS('landing.dlAsync.validatingFileIntegrity'))
            toggleLaunchArea(true)
            setLaunchPercentage(0)
            const loader = Instancias.LOADERS[inst.loader]
            // Forge y NeoForge arman su perfil con Java al jugar: acá se revisa la base.
            const { modulos } = loader.necesitaJava ? { modulos: [] } : await loader.perfil(inst)
            const serv = Instancias.construirServidor(inst, modulos, 17)
            const r = await Instancias.prepararArchivos(inst, serv, {
                cancelable,
                validando: p => setLaunchPercentage(p),
                bajando: p => {
                    setLaunchDetails(Lang.queryJS('landing.dlAsync.downloadingFiles'))
                    setDownloadPercentage(p)
                }
            })
            resultado = { reparados: r.bajados ?? 0 }
        }
    } catch(err) {
        fallo = true
        if(!err?.cancelado){
            LoggerUtil.getLogger('LaunchSuite').error('No se pudieron verificar los archivos.', err)
            showLaunchFailure(Lang.queryJS('inicio.verificar.errorTitulo'), err?.displayable || Lang.queryJS('landing.dlAsync.seeConsoleForDetails'), err)
        }
    }
    remote.getCurrentWindow().setProgressBar(-1)
    if(lanzamientoCancelado){
        return
    }
    if(!fallo && resultado != null){
        toggleLaunchArea(false)
        const n = resultado.reparados ?? 0
        setOverlayContent(Lang.queryJS('inicio.verificar.listoTitulo'),
            n > 0 ? Lang.queryJS('inicio.verificar.reparados', { n }) : Lang.queryJS('inicio.verificar.todoBien'),
            Lang.queryJS('inicio.verificar.entendido'))
        setOverlayHandler(() => toggleOverlay(false))
        toggleOverlay(true)
    }
}

/**
 * Abre Minecraft con los datos ya preparados. Sirve para servidores y para
 * instancias propias (distro null: sin Discord).
 */
async function lanzarProceso(serv, versionData, modLoaderData, distro){
    const loggerLaunchSuite = LoggerUtil.getLogger('LaunchSuite')
    if(lanzamientoCancelado){
        return
    }
    setLaunchDetails(Lang.queryJS('landing.dlAsync.preparingToLaunch'))
    {
        // El token de Minecraft dura 24 h y antes solo se refrescaba al abrir el launcher.
        if(!await validateSelectedAccount()) {
            toggleLaunchArea(false)
            return
        }

        // La lista de servidores del juego queda con la dirección de la distribution
        // (si el admin cambió el puerto, no se queda con el viejo).
        if(distro != null && serv.rawServer.address){
            try {
                const id = serv.rawServer.id
                const r = await require('./assets/js/serversdat').asegurarServidor(path.join(ConfigManager.getInstanceDirectory(), id), {
                    nombre: serv.rawServer.name,
                    direccion: serv.rawServer.address,
                    anterior: ConfigManager.getDireccionServidor(id)
                })
                if(r !== 'igual'){
                    loggerLaunchSuite.info(`servers.dat: ${serv.rawServer.name} → ${serv.rawServer.address} (${r}).`)
                }
                ConfigManager.setDireccionServidor(id, serv.rawServer.address)
                ConfigManager.save()
            } catch(err) {
                loggerLaunchSuite.warn('No se pudo actualizar servers.dat.', err)
            }
        }

        const authUser = ConfigManager.getSelectedAccount()
        loggerLaunchSuite.info(`Sending selected account (${authUser.displayName}) to ProcessBuilder.`)
        let pb = new ProcessBuilder(serv, versionData, modLoaderData, authUser, remote.app.getVersion())
        setLaunchDetails(Lang.queryJS('landing.dlAsync.launchingGame'))

        // const SERVER_JOINED_REGEX = /\[.+\]: \[CHAT\] [a-zA-Z0-9_]{1,16} joined the game/
        const SERVER_JOINED_REGEX = new RegExp(`\\[.+\\]: \\[CHAT\\] ${authUser.displayName} joined the game`)

        let proc = null
        const onLoadComplete = () => {
            toggleLaunchArea(false)
            if(proc == null){
                return
            }
            if(juegosAbiertos.has(proc)){
                proc.stdout.on('data', gameStateChange)
                alAbrirJuego()
            }
            proc.stdout.removeListener('data', tempListener)
            proc.stderr.removeListener('data', gameErrorListener)
        }
        const start = Date.now()

        // Attach a temporary listener to the client output.
        // Will wait for a certain bit of text meaning that
        // the client application has started, and we can hide
        // the progress bar stuff.
        const tempListener = function(data){
            if(GAME_LAUNCH_REGEX.test(data.trim())){
                const diff = Date.now()-start
                if(diff < MIN_LINGER) {
                    setTimeout(onLoadComplete, MIN_LINGER-diff)
                } else {
                    onLoadComplete()
                }
            }
        }

        // Listener for Discord RPC.
        const gameStateChange = function(data){
            data = data.trim()
            if(SERVER_JOINED_REGEX.test(data)){
                DiscordWrapper.updateDetails(Lang.queryJS('landing.discord.joined'))
            } else if(GAME_JOINED_REGEX.test(data)){
                DiscordWrapper.updateDetails(Lang.queryJS('landing.discord.joining'))
            }
        }

        const gameErrorListener = function(data){
            data = data.trim()
            if(data.indexOf('Could not find or load main class net.minecraft.launchwrapper.Launch') > -1){
                loggerLaunchSuite.error('Game launch failed, LaunchWrapper was not downloaded properly.')
                showLaunchFailure(Lang.queryJS('landing.dlAsync.errorDuringLaunchTitle'), Lang.queryJS('landing.dlAsync.launchWrapperNotDownloaded'))
            }
        }

        try {
            // Build Minecraft process.
            proc = pb.build()

            // Bind listeners to stdout.
            proc.stdout.on('data', tempListener)
            proc.stderr.on('data', gameErrorListener)

            setLaunchDetails(Lang.queryJS('landing.dlAsync.doneEnjoyServer'))

            // Últimas líneas del juego, para explicar qué pasó si se cae.
            const salida = []
            const guardarSalida = data => {
                salida.push(...String(data).split(/\r?\n/))
                if(salida.length > 4000){
                    salida.splice(0, salida.length - 4000)
                }
            }
            proc.stdout.on('data', guardarSalida)
            proc.stderr.on('data', guardarSalida)

            // Servidores a los que entra desde el menú Multijugador: también cuentan para
            // "lo más jugado", una vez por partida cada uno. El del lanzamiento ya se contó
            // al apretar Jugar. La dirección de Potatox es la misma para todos sus
            // servidores: solo cuenta como el de esta partida.
            {
                const { clave } = require('./assets/js/misservidores')
                const { conexionesEnLog } = require('./assets/js/frecuentes')
                const raw = serv.rawServer
                const propia = Instancias.obtener(raw.id) != null
                const dirPotatox = new Set(((distro ?? distroInicio)?.servers ?? []).map(s => clave(s.rawServer.address ?? '')).filter(Boolean))
                const contados = new Set([propia ? (raw.direccionJuego ? claveUsoMio(raw.direccionJuego) : null) : claveUsoPotatox(raw.id)])
                proc.stdout.on('data', d => {
                    let nuevos = 0
                    for(const direccion of conexionesEnLog(d)){
                        const k = dirPotatox.has(clave(direccion))
                            ? (propia ? null : claveUsoPotatox(raw.id))
                            : claveUsoMio(direccion)
                        if(k != null && !contados.has(k)){
                            contados.add(k)
                            registrarUsoServidor(k)
                            nuevos++
                        }
                    }
                    if(nuevos > 0){
                        ConfigManager.save()
                        if(typeof pintarMiosInicio === 'function'){
                            pintarMiosInicio()
                        }
                    }
                })
            }
            const inicioJuego = Date.now()
            const carpetaJuego = path.join(ConfigManager.getInstanceDirectory(), serv.rawServer.id)
            juegosAbiertos.set(proc, { id: serv.rawServer.id, nombre: serv.rawServer.name, carpeta: carpetaJuego, desde: inicioJuego })

            // Consola del juego en vivo (si está activada en Ajustes).
            let consola = null
            if(ConfigManager.getConsolaJuego() && typeof textosConsola === 'function'){
                try {
                    consola = require('./assets/js/consolajuego').iniciar({
                        id: serv.rawServer.id,
                        titulo: serv.rawServer.name,
                        carpetaLogs: path.join(carpetaJuego, 'logs'),
                        textos: textosConsola()
                    })
                    proc.stdout.on('data', d => consola.agregar(d, 'out'))
                    proc.stderr.on('data', d => consola.agregar(d, 'err'))
                } catch(err) {
                    loggerLaunchSuite.warn('No se pudo abrir la consola del juego.', err)
                    consola = null
                }
            }

            // Discord: "Jugando <nombre>" (si está activado en Ajustes).
            if(typeof discordJugando === 'function'){
                discordJugando(serv, distro)
            }

            const esteJuego = proc
            esteJuego.on('close', code => {
                juegosAbiertos.delete(esteJuego)
                consola?.fin(code)
                alCerrarJuego()
                // Tiempo jugado (solo instancias propias; los servidores no se guardan acá).
                const instJugada = Instancias.obtener(serv.rawServer.id)
                if(instJugada != null){
                    const segundos = Math.round((Date.now() - inicioJuego) / 1000)
                    Instancias.actualizar(instJugada.id, { tiempoJugado: (instJugada.tiempoJugado ?? 0) + segundos })
                    if(typeof pintarInstancias === 'function'){
                        pintarInstancias()
                    }
                }
                // La lista Multijugador pudo cambiar: Mis servidores (y Inicio) se releen.
                if(typeof refrescarMisServidores === 'function'){
                    refrescarMisServidores({ ping: false })
                }
                if(juegosAbiertos.size === 0 && typeof discordEnLauncher === 'function'){
                    discordEnLauncher()
                }
                // 0: el jugador cerró el juego. Otro código: se cayó.
                if(code != null && code !== 0 && typeof mostrarAyudaCrash === 'function'){
                    loggerLaunchSuite.warn(`Minecraft se cerró con código ${code}.`)
                    mostrarAyudaCrash({ carpetaJuego, salida: salida.join('\n'), desde: inicioJuego, codigo: code, servidor: serv })
                }
            })

        } catch(err) {

            loggerLaunchSuite.error('Error during launch', err)
            showLaunchFailure(Lang.queryJS('landing.dlAsync.errorDuringLaunchTitle'), Lang.queryJS('landing.dlAsync.checkConsoleForDetails'), err)

        }
    }

}
