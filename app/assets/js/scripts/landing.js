/**
 * Script for landing.ejs
 */
// Requirements
const { URL }                 = require('url')
const {
    MojangRestAPI
}                             = require('helios-core/mojang')
const {
    RestResponseStatus,
    isDisplayableError,
    validateLocalFile
}                             = require('helios-core/common')
const {
    FullRepair,
    DistributionIndexProcessor,
    MojangIndexProcessor,
    downloadFile
}                             = require('helios-core/dl')
const {
    validateSelectedJvm,
    ensureJavaDirIsRoot,
    javaExecFromRoot,
    discoverBestJvmInstallation,
    latestOpenJDK,
    extractJdk
}                             = require('helios-core/java')

// Internal Requirements
const DiscordWrapper          = require('./assets/js/discordwrapper')
const ProcessBuilder          = require('./assets/js/processbuilder')
const Instancias              = require('./assets/js/instancias')

// Launch Elements
const launch_progress         = document.getElementById('launch_progress')
const launch_progress_label   = document.getElementById('launch_progress_label')
const launch_details_text     = document.getElementById('launch_details_text')
const user_text               = document.getElementById('user_text')

const loggerLanding = LoggerUtil.getLogger('Landing')

/* Launch Progress Wrapper Functions */

/**
 * Show/hide the loading area.
 * 
 * @param {boolean} loading True if the loading area should be shown, otherwise false.
 */
function toggleLaunchArea(loading){
    // Después de cancelar, lo que siga corriendo no vuelve a mostrar el progreso.
    if(loading && lanzamientoCancelado){
        return
    }
    // El progreso es un panel flotante y deshabilita todos los botones JUGAR.
    document.body.toggleAttribute('lanzando', loading)
    if(!loading){
        inicioBajada = null
        document.getElementById('launch_eta').hidden = true
    }
}

/* ---------- Cancelar la descarga o preparación en curso ---------- */

/** Lo que se está preparando ahora se puede cancelar (se pone en false al empezar). */
let lanzamientoCancelado = false
/** Funciones que detienen lo que corre (procesos de descarga). */
const alCancelarLanzamiento = new Set()

function empezarLanzamiento(){
    lanzamientoCancelado = false
    alCancelarLanzamiento.clear()
}

/** Registra cómo detener algo mientras se prepara el juego. Devuelve cómo sacarlo. */
function cancelable(fn){
    alCancelarLanzamiento.add(fn)
    return () => alCancelarLanzamiento.delete(fn)
}

function cancelarLanzamiento(){
    if(!document.body.hasAttribute('lanzando')){
        return
    }
    LoggerUtil.getLogger('LaunchSuite').info('El jugador canceló la descarga.')
    lanzamientoCancelado = true
    for(const fn of alCancelarLanzamiento){
        try {
            fn()
        } catch(_err) {
            // Ya había terminado.
        }
    }
    alCancelarLanzamiento.clear()
    remote.getCurrentWindow().setProgressBar(-1)
    toggleLaunchArea(false)
}
document.getElementById('launch_cancelar').addEventListener('click', cancelarLanzamiento)

/** Para el tiempo restante de la descarga. */
let inicioBajada = null

function textoRestante(segundos){
    if(segundos < 60){
        return Lang.queryJS('inicio.restanteSegundos')
    }
    const min = Math.round(segundos / 60)
    return Lang.queryJS('inicio.restanteMinutos', { min })
}

/**
 * Set the details text of the loading area.
 * 
 * @param {string} details The new text for the loading details.
 */
function setLaunchDetails(details){
    launch_details_text.textContent = details
}

/**
 * Set the value of the loading progress bar and display that value.
 * 
 * @param {number} percent Percentage (0-100)
 */
function setLaunchPercentage(percent){
    launch_progress.setAttribute('max', 100)
    launch_progress.setAttribute('value', percent)
    launch_progress_label.textContent = percent + '%'
}

/**
 * Set the value of the OS progress bar and display that on the UI.
 * 
 * @param {number} percent Percentage (0-100)
 */
function setDownloadPercentage(percent){
    remote.getCurrentWindow().setProgressBar(percent/100)
    setLaunchPercentage(percent)
    // Tiempo restante estimado con lo que lleva (se muestra pasado el 3 %).
    const eta = document.getElementById('launch_eta')
    if(inicioBajada == null || percent < (inicioBajada.desde ?? 0)){
        inicioBajada = { t: Date.now(), desde: percent }
    }
    const hecho = percent - inicioBajada.desde
    const pasado = (Date.now() - inicioBajada.t) / 1000
    if(hecho >= 3 && pasado > 2 && percent < 100){
        eta.textContent = textoRestante(pasado * (100 - percent) / hecho)
        eta.hidden = false
    } else if(percent >= 100){
        eta.hidden = true
    }
}

/**
 * Enable or disable the launch button.
 * 
 * @param {boolean} val True to enable, false to disable.
 */
function setLaunchEnabled(val){
    document.getElementById('launch_button').disabled = !val
}

/**
 * Id del servidor o instancia que se está lanzando. La configuración de Java
 * (ejecutable, RAM) se guarda con este id.
 */
let idLanzamiento = null
/** Para "Reintentar" cuando el juego se cae. */
let ultimoLanzamiento = null
/** Qué hacer cuando ya hay un Java válido (lo usa asyncSystemScan). */
let alTenerJava = () => dlAsync()

/**
 * Pregunta con el aviso del launcher. Resuelve true si el jugador acepta.
 */
function preguntarAntesDeJugar(titulo, texto, si){
    return new Promise(resolver => {
        setOverlayContent(titulo, texto, si, Lang.queryJS('inicio.cancelar'))
        setOverlayHandler(() => {
            toggleOverlay(false)
            resolver(true)
        })
        setDismissHandler(() => {
            toggleOverlay(false)
            resolver(false)
        })
        toggleOverlay(true, true)
    })
}

/**
 * Avisos antes de abrir el juego: servidor apagado o cerrado, y otro juego
 * ya abierto (más fuerte si es la misma carpeta). Nunca bloquea: el jugador
 * puede seguir igual.
 *
 * @param {{tipo: 'servidor'|'instancia', id: string, nombre: string, carpeta: string}} d
 * @returns {Promise<boolean>} true para seguir.
 */
async function antesDeJugar(d){
    const q = (k, p) => Lang.queryJS('inicio.antesDeJugar.' + k, p)
    if(d.tipo === 'servidor' && typeof estadoServidor === 'function'){
        const clave = estadoServidor(d.id).clave
        if(['apagado', 'cerrado', 'sinConexion', 'proximamente', 'pruebas'].includes(clave)){
            const seguir = await preguntarAntesDeJugar(q(clave + 'Titulo', { nombre: HtmlSeguro.escapar(d.nombre) }), q(clave + 'Texto'), q('jugarIgual'))
            if(!seguir){
                return false
            }
        }
    }
    if(juegosAbiertos.size > 0){
        if(juegoAbiertoEnCarpeta(d.carpeta)){
            return preguntarAntesDeJugar(q('mismoTitulo', { nombre: HtmlSeguro.escapar(d.nombre) }), q('mismoTexto'), q('mismoSi'))
        }
        const abiertos = [...new Set([...juegosAbiertos.values()].map(j => HtmlSeguro.escapar(j.nombre)))].join(', ')
        return preguntarAntesDeJugar(q('otroTitulo'), q('otroTexto', { abiertos }), q('otroSi'))
    }
    return true
}

/**
 * Lanza el servidor seleccionado (del distribution.json).
 */
async function lanzarServidor(){
    // Con una actualización obligatoria pendiente no se juega.
    if(document.body.hasAttribute('actualizacionObligatoria')){
        return
    }
    // Mientras se prepara otro juego, no (la barra de progreso es una sola).
    if(document.body.hasAttribute('lanzando')){
        return
    }
    {
        const id = ConfigManager.getSelectedServer()
        const nombre = (await DistroAPI.getDistribution())?.getServerById(id)?.rawServer.name ?? id
        if(!await antesDeJugar({ tipo: 'servidor', id, nombre, carpeta: path.join(ConfigManager.getInstanceDirectory(), id) })){
            return
        }
    }
    empezarLanzamiento()
    loggerLanding.info('Launching game..')
    try {
        idLanzamiento = ConfigManager.getSelectedServer()
        ultimoLanzamiento = () => lanzarServidor()
        alTenerJava = () => dlAsync()
        const server = (await DistroAPI.getDistribution()).getServerById(idLanzamiento)
        guardarUltimaSeleccion('servidor', idLanzamiento)
        const jExe = ConfigManager.getJavaExecutable(idLanzamiento)
        if(jExe == null){
            await asyncSystemScan(server.effectiveJavaOptions)
        } else {

            setLaunchDetails(Lang.queryJS('landing.launch.pleaseWait'))
            toggleLaunchArea(true)
            setLaunchPercentage(0, 100)

            const details = await validateSelectedJvm(ensureJavaDirIsRoot(jExe), server.effectiveJavaOptions.supported)
            if(details != null){
                loggerLanding.info('Jvm Details', details)
                await dlAsync()

            } else {
                await asyncSystemScan(server.effectiveJavaOptions)
            }
        }
    } catch(err) {
        loggerLanding.error('Unhandled error in during launch process.', err)
        showLaunchFailure(Lang.queryJS('landing.launch.failureTitle'), Lang.queryJS('landing.launch.failureText'), err)
    }
}

/**
 * Lanza una instancia propia (Vanilla, Fabric). Baja lo que falte, busca o baja
 * el Java que pide esa versión de Minecraft y abre el juego.
 *
 * @param {string} id El id de la instancia (local-...).
 */
/**
 * @param {string} id La instancia.
 * @param {string} [destino] Servidor de "Mis servidores" al que entrar directo.
 */
async function lanzarInstancia(id, destino = null){
    // Con una actualización obligatoria pendiente no se juega.
    if(document.body.hasAttribute('actualizacionObligatoria')){
        return
    }
    if(document.body.hasAttribute('lanzando')){
        return
    }
    const inst = Instancias.obtener(id)
    if(inst == null){
        return
    }
    if(ConfigManager.getSelectedAccount() == null){
        loggerLanding.error('You must be logged into an account.')
        return
    }
    if(!await antesDeJugar({ tipo: 'instancia', id, nombre: inst.nombre, carpeta: Instancias.carpeta(id) })){
        return
    }
    empezarLanzamiento()
    loggerLanding.info(`Launching local instance ${id}..`)
    idLanzamiento = id
    ultimoLanzamiento = () => lanzarInstancia(id, destino)
    guardarUltimaSeleccion('instancia', id, destino)

    setLaunchDetails(Lang.queryJS('inicio.lanzar.preparando'))
    toggleLaunchArea(true)
    setLaunchPercentage(0)

    try {
        const loader = Instancias.LOADERS[inst.loader]
        // Forge y NeoForge corren su instalador con el Java de la instancia: su perfil
        // se arma más abajo, cuando ya hay Java. Vanilla y Fabric, ahora.
        let { modManifest, modulos } = loader.necesitaJava ? { modManifest: null, modulos: [] } : await loader.perfil(inst)
        let serv = Instancias.construirServidor(inst, modulos, 17, destino)

        setLaunchDetails(Lang.queryJS('landing.dlAsync.validatingFileIntegrity'))
        let bajando = false
        const { javaMajor } = await Instancias.prepararArchivos(inst, serv, {
            cancelable,
            validando: p => setLaunchPercentage(p),
            bajando: p => {
                if(!bajando){
                    bajando = true
                    setLaunchDetails(Lang.queryJS('landing.dlAsync.downloadingFiles'))
                }
                setDownloadPercentage(p)
            }
        })
        remote.getCurrentWindow().setProgressBar(-1)

        // Ahora se sabe qué Java pide esta versión de Minecraft.
        serv = Instancias.construirServidor(inst, modulos, javaMajor, destino)
        ConfigManager.ensureJavaConfig(id, serv.effectiveJavaOptions, null)
        ConfigManager.setModConfiguration(id, { id, mods: {} })
        ConfigManager.save()

        const versionData = await new MojangIndexProcessor(ConfigManager.getCommonDirectory(), inst.mc).getVersionJson()
        alTenerJava = async () => {
            if(loader.necesitaJava){
                toggleLaunchArea(true)
                setLaunchPercentage(0)
                const perfil = await loader.perfil(Instancias.obtener(id), {
                    java: ConfigManager.getJavaExecutable(id),
                    detalle: texto => setLaunchDetails(texto)
                })
                modManifest = perfil.modManifest
                modulos = perfil.modulos
                serv = Instancias.construirServidor(inst, modulos, javaMajor, destino)
            }
            await ofrecerImportarAjustes(objetivoImportInstancia(Instancias.obtener(id)), id)
            await lanzarProceso(serv, versionData, modManifest, null)
        }

        const jExe = ConfigManager.getJavaExecutable(id)
        const valido = jExe != null && await validateSelectedJvm(ensureJavaDirIsRoot(jExe), serv.effectiveJavaOptions.supported) != null
        if(valido){
            await alTenerJava()
        } else {
            await asyncSystemScan(serv.effectiveJavaOptions)
        }
    } catch(err) {
        loggerLanding.error('Error while launching local instance.', err)
        remote.getCurrentWindow().setProgressBar(-1)
        showLaunchFailure(Lang.queryJS('landing.dlAsync.errorDuringLaunchTitle'), err.displayable || Lang.queryJS('landing.dlAsync.seeConsoleForDetails'), err)
    }
}

/**
 * Recuerda lo último que se jugó, para "Continuar donde quedaste", y lo cuenta
 * para "lo más jugado" en Inicio.
 *
 * @param {string} tipo 'servidor' (de Potatox) o 'instancia'.
 * @param {string} id
 * @param {string} [direccion] Al jugar una instancia, el de Mis servidores al que
 *  entra directo (se cuenta para elegir cuáles mostrar en Inicio).
 */
function guardarUltimaSeleccion(tipo, id, direccion = null){
    ConfigManager.setUltimaSeleccion({ tipo, id })
    if(tipo === 'instancia'){
        const inst = Instancias.obtener(id)
        Instancias.actualizar(id, { ultimaVez: new Date().toISOString(), vecesJugada: (inst?.vecesJugada ?? 0) + 1 })
    }
    if(tipo === 'servidor'){
        registrarUsoServidor(claveUsoPotatox(id))
    } else if(direccion){
        registrarUsoServidor(claveUsoMio(direccion))
    }
    ConfigManager.save()
    if(typeof pintarContinuar === 'function'){
        pintarContinuar()
    }
}

/*
 * Claves de "veces jugado": los de Potatox por id (todos comparten la dirección del
 * proxy) y los propios por dirección normalizada.
 */
const claveUsoPotatox = id => 'p:' + id
const claveUsoMio = direccion => 's:' + require('./assets/js/misservidores').clave(direccion)

/** Una vez jugado a ese servidor (no guarda: lo hace quien llama). */
function registrarUsoServidor(clave){
    ConfigManager.setUsoServidores(require('./assets/js/frecuentes').registrar(ConfigManager.getUsoServidores(), clave))
}

document.getElementById('launch_button').addEventListener('click', () => lanzarServidor())

// Bind settings button
document.getElementById('settingsMediaButton').onclick = async e => {
    await prepareSettings()
    switchView(getCurrentView(), VIEWS.settings)
}

// Bind selected account
function updateSelectedAccount(authUser){
    let username = Lang.queryJS('landing.selectedAccount.noAccountSelected')
    if(authUser != null && authUser.displayName != null){
        username = authUser.displayName
    }
    user_text.textContent = username
    refrescarAvatarCuenta()
    if(typeof pintarSaludo === 'function'){
        pintarSaludo()
    }
    // La distribution depende de la cuenta (el admin recibe los servidores de prueba).
    const uuid = authUser?.uuid ?? null
    if(uuid !== uuidDistribution){
        const antes = uuidDistribution
        uuidDistribution = uuid
        if(antes !== undefined){
            refrescarDistroPorCuenta()
        }
    }
}

// undefined hasta la primera cuenta: la carga inicial ya va con la cuenta activa.
let uuidDistribution

/**
 * Vuelve a pedir la distribution con la cuenta nueva. Si el servidor elegido ya
 * no está en la lista (por ejemplo, uno de prueba), se elige el principal.
 */
async function refrescarDistroPorCuenta(){
    try {
        const data = await DistroAPI.refreshDistributionOrFallback()
        if(data == null){
            return
        }
        if(data.getServerById(ConfigManager.getSelectedServer()) == null && data.getMainServer() != null){
            ConfigManager.setSelectedServer(data.getMainServer().rawServer.id)
            ConfigManager.save()
        }
        onDistroRefresh(data)
    } catch(err) {
        loggerLanding.warn('No se pudo refrescar la distribution tras cambiar de cuenta.', err)
    }
}

/**
 * Actualiza la cabeza de la cuenta en la barra lateral.
 *
 * @param {number} bust Opcional. Para saltar la caché de mc-heads.net tras cambiar la skin.
 */
function refrescarAvatarCuenta(bust){
    const acc = ConfigManager.getSelectedAccount()
    const img = document.getElementById('cuentaCabeza')
    if(acc?.uuid != null){
        img.src = `https://mc-heads.net/avatar/${acc.uuid}/64${bust ? '?v=' + bust : ''}`
    } else {
        img.src = 'assets/images/potato/icono-64.png'
    }
}
updateSelectedAccount(ConfigManager.getSelectedAccount())

// Bind selected server
function updateSelectedServer(serv){
    if(getCurrentView() === VIEWS.settings){
        fullSettingsSave()
    }
    ConfigManager.setSelectedServer(serv != null ? serv.rawServer.id : null)
    ConfigManager.save()
    if(getCurrentView() === VIEWS.settings){
        animateSettingsTabRefresh()
    }
    setLaunchEnabled(serv != null)
}

// Estado de los servicios de Mojang, en tres grupos: login, sesiones y skins.
const GRUPOS_MOJANG = {
    login: ['microsoft-o-auth-server', 'xbox-live-auth-server', 'xbox-live-gatekeeper', 'microsoft-minecraft-api', 'microsoft-minecraft-profile'],
    sesiones: ['mojang-multiplayer-session-service'],
    skins: ['minecraft-skins']
}
const refreshMojangStatuses = async function(){
    loggerLanding.info('Refreshing Mojang Statuses..')

    const response = await MojangRestAPI.status()
    let statuses
    if(response.responseStatus === RestResponseStatus.SUCCESS) {
        statuses = response.data
    } else {
        loggerLanding.warn('Unable to refresh Mojang service status.')
        statuses = MojangRestAPI.getDefaultStatuses()
    }

    // El peor estado del grupo; gris solo si no se sabe nada.
    const peor = lista => {
        const estados = statuses.filter(s => lista.includes(s.service)).map(s => s.status)
        for(const e of ['red', 'yellow', 'green']){
            if(estados.includes(e)){
                return e
            }
        }
        return 'grey'
    }
    const conProblemas = []
    for(const [grupo, servicios] of Object.entries(GRUPOS_MOJANG)){
        const estado = peor(servicios)
        const detalle = statuses.filter(s => servicios.includes(s.service))
            .map(s => `${s.name}: ${Lang.queryJS('inicio.mojangEstado.' + s.status)}`).join('\n')
        for(const el of document.querySelectorAll(`.mojangItem[data-grupo="${grupo}"]`)){
            el.setAttribute('estado', estado)
            el.title = detalle
        }
        if(estado === 'red' || estado === 'yellow'){
            conProblemas.push({ grupo, estado })
        }
    }
    // En la barra lateral solo si algo falla: con todo bien (o sin saber) no ocupa lugar.
    const aviso = document.getElementById('mojangAviso')
    aviso.hidden = conProblemas.length === 0
    if(conProblemas.length > 0){
        const nombres = conProblemas.map(p => Lang.queryJS('inicio.mojangGrupo.' + p.grupo)).join(', ')
        aviso.setAttribute('estado', conProblemas.some(p => p.estado === 'red') ? 'red' : 'yellow')
        document.getElementById('mojangAvisoTexto').textContent = Lang.queryJS('inicio.mojangProblema', { servicios: nombres })
    }
}
document.getElementById('mojangAviso').addEventListener('click', () => abrirAjustesEn('settingsTabAbout'))

refreshMojangStatuses()
// Refresh statuses every hour. The status page itself refreshes every day so...
let mojangStatusListener = setInterval(() => refreshMojangStatuses(true), 60*60*1000)

/**
 * Causa probable de un error, en palabras del jugador (o null si no se sabe).
 */
function causaDeError(err){
    if(err == null){
        return null
    }
    const codigo = err.code ?? err.cause?.code ?? ''
    const texto = `${codigo} ${err.message ?? ''}`
    const c = k => Lang.queryJS('landing.causa.' + k)
    if(/ENOSPC|not enough space|espacio/i.test(texto)){
        return c('disco')
    }
    if(/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ESOCKETTIMEDOUT|ENETUNREACH|socket hang up|network|timed? ?out/i.test(texto)){
        return c('red')
    }
    if(/EPERM|EACCES|EBUSY|operation not permitted|resource busy/i.test(texto)){
        return c('bloqueado')
    }
    if(/sha1|hash|checksum|integrity/i.test(texto)){
        return c('archivo')
    }
    if(/java|jvm/i.test(texto)){
        return c('java')
    }
    return null
}

/**
 * Shows an error overlay, toggles off the launch area.
 *
 * @param {string} title The overlay title.
 * @param {string} desc The overlay description.
 * @param {Error} [err] El error, para mostrar la causa y el detalle.
 */
function showLaunchFailure(title, desc, err){
    // El jugador canceló: lo que falle después (procesos cortados) no es un error.
    if(lanzamientoCancelado){
        toggleLaunchArea(false)
        return
    }
    let detalle = ''
    if(err != null && typeof desc === 'string'){
        const causa = causaDeError(err)
        const mensaje = String(err.message ?? err.desc ?? err).split('\n')[0].slice(0, 300)
        // Sin tokens ni carpeta de usuario, igual que en el reporte.
        const limpio = require('./assets/js/reporte').limpiar(mensaje)
        detalle = (causa ? `<p class="falloCausa">${causa}</p>` : '')
            + (limpio && limpio !== 'undefined' ? `<code class="falloDetalle">${HtmlSeguro.escapar(limpio)}</code>` : '')
    }
    setOverlayContent(
        title,
        `<img class="overlayMascota" src="assets/images/potato/mascota-error.png" alt="">${desc}${detalle}`,
        Lang.queryJS('landing.launch.okay')
    )
    if(typeof ofrecerReporte === 'function'){
        ofrecerReporte({ id: idLanzamiento, titulo: title, mensaje: `${desc}${detalle}` })
    }
    setOverlayHandler(null)
    toggleOverlay(true)
    toggleLaunchArea(false)
}

/* System (Java) Scan */

