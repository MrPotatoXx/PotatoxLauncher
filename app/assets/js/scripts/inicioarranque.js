/**
 * Perfil, ajustes del launcher, arranque de la página de inicio y aviso sin conexión.
 * Parte de inicio.js (se carga después de inicioinstancias.js, comparte su ámbito global).
 */

/* ---------- Perfil ---------- */

let perfilVisor = null

function refrescarPerfil(bust){
    const acc = ConfigManager.getSelectedAccount()
    document.getElementById('perfilNombre').textContent = acc?.displayName ?? ''
    document.getElementById('perfilUuid').textContent = acc?.uuid ?? ''
    if(acc?.uuid == null || seccionActual !== 'perfil'){
        return
    }
    try {
        if(perfilVisor == null){
            const skinview3d = loadSkinview3d()
            const canvas = document.getElementById('perfilSkin')
            perfilVisor = new skinview3d.SkinViewer({ canvas, width: 300, height: 420 })
            perfilVisor.fov = 40
            perfilVisor.zoom = 0.85
            perfilVisor.controls.enableZoom = false
            perfilVisor.controls.enablePan = false
            perfilVisor.animation = new skinview3d.IdleAnimation()
            perfilVisor.playerObject.rotation.y = -0.5
        }
        perfilVisor.renderPaused = false
        perfilVisor.loadSkin(`https://mc-heads.net/skin/${acc.uuid}${bust ? '?v=' + bust : ''}`, { model: 'auto-detect' })
    } catch(err) {
        loggerInicio.warn('No se pudo mostrar la skin.', err)
    }
}

const seccionPerfil = document.getElementById('seccionPerfil')
async function abrirAjustesEn(pestana){
    await prepareSettings()
    switchView(getCurrentView(), VIEWS.settings, 500, 500, () => {
        settingsNavItemListener(document.querySelector(`.settingsNavItem[rSc="${pestana}"]`), false)
    })
}
seccionPerfil.querySelector('[data-accion="skin"]').addEventListener('click', () => abrirAjustesEn('settingsTabSkin'))
seccionPerfil.querySelector('[data-accion="cuentas"]').addEventListener('click', () => abrirAjustesEn('settingsTabAccount'))

/* ---------- Ajustes del launcher: idioma y RAM por defecto ---------- */

const ajusteIdioma = document.getElementById('ajusteIdioma')
const ajusteRam = document.getElementById('ajusteRam')
const ajusteRamAuto = document.getElementById('ajusteRamAuto')

function pintarAjustesLauncher(){
    ajusteIdioma.value = ConfigManager.getIdioma()
    const total = require('os').totalmem() / GB
    ajusteRam.max = Math.max(2, Math.floor(total - 1))
    const mb = ConfigManager.getRamPorDefecto()
    ajusteRamAuto.checked = mb == null
    ajusteRam.disabled = mb == null
    ajusteRam.value = mb != null ? mb / 1024 : ramAGb(ConfigManager.getRamPorDefectoTexto())
    document.getElementById('ajusteRamValor').textContent = `${ajusteRam.value} GB`
}

ajusteIdioma.addEventListener('change', () => {
    ConfigManager.setIdioma(ajusteIdioma.value)
    ConfigManager.save()
    confirmar(tInicio('idiomaTitulo'), tInicio('idiomaTexto'), tInicio('idiomaReiniciar'), () => {
        remote.app.relaunch()
        remote.app.exit(0)
    })
})
ajusteRamAuto.addEventListener('change', () => {
    ConfigManager.setRamPorDefecto(ajusteRamAuto.checked ? null : Math.round(parseFloat(ajusteRam.value) * 1024))
    ConfigManager.save()
    pintarAjustesLauncher()
})
ajusteRam.addEventListener('input', () => {
    document.getElementById('ajusteRamValor').textContent = `${ajusteRam.value} GB`
})
ajusteRam.addEventListener('change', () => {
    ConfigManager.setRamPorDefecto(Math.round(parseFloat(ajusteRam.value) * 1024))
    ConfigManager.save()
})

/* ---------- Arranque ---------- */

async function cargarExtras(){
    // Sin servidor se usa la última copia buena; sin copia, valores por defecto.
    const { datos } = await Servidor.leerJson('servidores-extra.json')
    if(datos?.servidores != null){
        extrasServidores = datos.servidores
    }
}

function pintarTodo(){
    pintarSaludo()
    pintarServidores()
    pintarInstancias()
    pintarContinuar()
}

/**
 * Lo llama uibinder.js cuando ya está la distribution.
 */
function iniciarInicio(data){
    distroInicio = data
    pintarTodo()
    pintarAjustesLauncher()
    cargarExtras().then(() => {
        pintarTodo()
        if(seccionActual === 'servidor'){
            pintarVistaServidor()
        }
    })
    cargarNoticias()
    pingTodos()
    // Mis servidores también van en Inicio: se leen ya (sin ping a todos; sin los de Potatox).
    if(typeof refrescarMisServidores === 'function'){
        refrescarMisServidores({ ping: false })
    }
    if(typeof discordIniciar === 'function'){
        discordIniciar()
    }
}

/**
 * Lo llama uibinder.js cada vez que se refresca la distribution.
 */
function refrescarInicio(data){
    distroInicio = data
    pintarServidores()
    pintarContinuar()
    if(typeof refrescarMisServidores === 'function'){
        refrescarMisServidores({ ping: false })
    }
}

/**
 * "Actualizar datos": vuelve a pedir la distribution, servidores-extra.json, las
 * noticias, el estado de cada servidor y el de Mojang, sin reiniciar el launcher.
 */
let refrescando = false
async function refrescarTodo(){
    if(refrescando){
        return
    }
    refrescando = true
    const botones = [...document.querySelectorAll('[data-accion="actualizarServidores"]')]
    const t = k => Lang.queryJS('inicio.refrescar.' + k)
    const ponerTexto = texto => {
        for(const b of botones){
            b.querySelector('.textoActualizarServidores').textContent = texto
        }
    }
    for(const b of botones){
        const span = b.querySelector('.textoActualizarServidores')
        span.dataset.original ??= span.textContent
    }
    for(const b of botones){
        b.setAttribute('cargando', '')
        b.disabled = true
    }
    ponerTexto(t('actualizando'))
    try {
        const data = await DistroAPI.refreshDistributionOrFallback()
        if(data != null){
            if(data.getServerById(ConfigManager.getSelectedServer()) == null && data.getMainServer() != null){
                ConfigManager.setSelectedServer(data.getMainServer().rawServer.id)
                ConfigManager.save()
            }
            onDistroRefresh(data)
        }
        await Promise.all([cargarExtras(), cargarNoticias(), refreshMojangStatuses()])
        pintarTodo()
        if(seccionActual === 'servidor'){
            // El servidor que se estaba viendo puede haber desaparecido.
            if(servidorPorId(idVista()) == null){
                irA('servidores')
            } else {
                pintarVistaServidor()
            }
        }
        await pingTodos()
        ponerTexto(Servidor.estado.alcanzable === false ? t('sinConexion') : t('listo'))
    } catch(err) {
        loggerInicio.warn('No se pudo actualizar.', err)
        ponerTexto(t('sinConexion'))
        avisoConexion('sinInternet', true)
    } finally {
        for(const b of botones){
            b.removeAttribute('cargando')
            b.disabled = false
        }
        refrescando = false
        setTimeout(() => {
            if(!refrescando){
                for(const b of botones){
                    const span = b.querySelector('.textoActualizarServidores')
                    span.textContent = span.dataset.original
                }
            }
        }, 3000)
    }
}
for(const b of document.querySelectorAll('[data-accion="actualizarServidores"]')){
    b.addEventListener('click', refrescarTodo)
}
document.addEventListener('keydown', e => {
    if(e.key === 'F5' && !e.ctrlKey && !e.shiftKey && !e.altKey && getCurrentView() === VIEWS.landing){
        e.preventDefault()
        refrescarTodo()
    }
})

// Estados y noticias se refrescan solos. Con la ventana minimizada, solo si los
// avisos están prendidos (y los estados más espaciado: cada 3 minutos).
let vueltasPing = 0
setInterval(() => {
    vueltasPing++
    const minimizada = document.hidden
    if(distroInicio != null && (!minimizada || (ConfigManager.getAvisos() && vueltasPing % 3 === 0))){
        pingTodos()
    }
}, 60000)
setInterval(() => {
    if(!document.hidden || ConfigManager.getAvisos()){
        cargarNoticias()
    }
}, 15 * 60000)

/**
 * Aviso de Windows si están prendidos y el launcher no está a la vista.
 * Al hacer clic, el launcher vuelve al frente y hace `alClic`.
 */
function notificar(titulo, texto, alClic){
    if(!ConfigManager.getAvisos() || (document.hasFocus() && !document.hidden)){
        return
    }
    try {
        const aviso = new Notification(titulo, { body: texto, icon: 'assets/images/potato/icono-64.png', silent: false })
        aviso.onclick = () => {
            const ventana = remote.getCurrentWindow()
            if(ventana.isMinimized()){
                ventana.restore()
            }
            ventana.show()
            ventana.focus()
            alClic?.()
        }
    } catch(err) {
        loggerInicio.warn('No se pudo mostrar el aviso de Windows.', err)
    }
}

/* ---------- Aviso de conexión (modo sin conexión) ---------- */

/** Avisos activos: 'sesion' (no se pudo renovar la sesión) y 'sinInternet'. */
const avisosConexion = new Set()
/** Los que el jugador cerró (vuelven si cambia el estado). */
const avisosCerrados = new Set()

function pintarAvisoConexion(){
    const caja = document.getElementById('avisoConexion')
    const clave = ['sesion', 'sinInternet'].find(k => avisosConexion.has(k) && !avisosCerrados.has(k))
    caja.hidden = clave == null
    if(clave != null){
        document.getElementById('avisoConexionTexto').textContent = Lang.queryJS('inicio.conexion.' + clave)
    }
}

/**
 * Prende o apaga un aviso de conexión. Lo llama uibinder.js (sesión) y la
 * lista de servidores (sin internet).
 */
function avisoConexion(clave, activo){
    if(activo === avisosConexion.has(clave)){
        return
    }
    if(activo){
        avisosConexion.add(clave)
    } else {
        avisosConexion.delete(clave)
    }
    avisosCerrados.delete(clave)
    pintarAvisoConexion()
}

document.getElementById('avisoConexionCerrar').addEventListener('click', () => {
    for(const k of avisosConexion){
        avisosCerrados.add(k)
    }
    pintarAvisoConexion()
})

document.getElementById('avisoConexionReintentar').addEventListener('click', async () => {
    await refrescarTodo()
    if(avisosConexion.has('sesion') && typeof validateSelectedAccount === 'function'){
        await validateSelectedAccount()
    }
})

// Windows avisa cuando se corta o vuelve internet.
window.addEventListener('offline', () => avisoConexion('sinInternet', true))
window.addEventListener('online', () => {
    refrescarTodo()
    if(avisosConexion.has('sesion') && typeof validateSelectedAccount === 'function'){
        validateSelectedAccount()
    }
})
