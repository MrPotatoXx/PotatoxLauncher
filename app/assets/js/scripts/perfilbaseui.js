/**
 * Ajustes → Minecraft → Perfil base, y "Usar estos ajustes como base" en la vista
 * de una instancia o de un servidor.
 */
const PerfilBase = require('./assets/js/perfilbase')

const tPb = (k, p) => Lang.queryJS('settings.perfilBase.' + k, p)
const loggerPb = LoggerUtil.getLogger('PerfilBase')

/**
 * Servidores e instancias de este launcher, con su carpeta y si ya tienen ajustes.
 *
 * @returns {Promise<Array<{id: string, nombre: string, mc: string|null, dir: string, tieneAjustes: boolean}>>}
 */
async function carpetasDeJuego(){
    const fs = require('fs-extra')
    const path = require('path')
    const lista = []
    for(const serv of DistroAPI.distribution?.servers ?? []){
        lista.push({ id: serv.rawServer.id, nombre: serv.rawServer.name, mc: serv.rawServer.minecraftVersion, dir: path.join(ConfigManager.getInstanceDirectory(), serv.rawServer.id) })
    }
    for(const inst of Instancias.listar()){
        lista.push({ id: inst.id, nombre: inst.nombre, mc: inst.mc, dir: Instancias.carpeta(inst.id) })
    }
    await Promise.all(lista.map(async c => {
        c.tieneAjustes = await fs.pathExists(path.join(c.dir, 'options.txt'))
    }))
    return lista
}

function mensajePb(texto, error = false){
    const m = document.getElementById('perfilBaseMensaje')
    m.textContent = texto
    m.toggleAttribute('error', error)
}

function fechaCorta(iso){
    if(!iso){
        return ''
    }
    try {
        return new Date(iso).toLocaleDateString(Lang.queryJS('settings.minecraftImport.locale'), { day: 'numeric', month: 'long', year: 'numeric' })
    } catch(_err) {
        return ''
    }
}

let carpetasPb = []

/** El perfil base sirve para todo: los nombres de teclas se buscan en todos los mods. */
async function jarsDeTodo(){
    const NombresTeclas = require('./assets/js/nombresteclas')
    const path = require('path')
    const rutas = (DistroAPI.distribution?.servers ?? []).flatMap(s => typeof jarsDeServidor === 'function' ? jarsDeServidor(s) : [])
    for(const inst of Instancias.listar()){
        rutas.push(...await NombresTeclas.jarsDe(path.join(Instancias.carpeta(inst.id), 'mods')))
    }
    return rutas
}

async function refrescarPerfilBase(){
    const estado = await PerfilBase.estado()
    carpetasPb = await carpetasDeJuego()

    document.getElementById('perfilBaseOfrecer').checked = ConfigManager.getPerfilBaseOfrecer()
    const origen = document.getElementById('perfilBaseOrigen')
    const detalle = document.getElementById('perfilBaseDetalle')
    const caja = document.getElementById('perfilBase')
    caja.toggleAttribute('vacio', estado == null)
    if(estado == null){
        origen.textContent = tPb('vacio')
        detalle.textContent = tPb('vacioDetalle')
    } else {
        origen.textContent = estado.nombre ? tPb('tomadoDe', { nombre: estado.nombre }) : tPb('guardado')
        detalle.textContent = [estado.mc ? `Minecraft ${estado.mc}` : null, estado.fecha ? tPb('actualizado', { fecha: fechaCorta(estado.fecha) }) : null].filter(Boolean).join(' · ')
    }
    document.getElementById('perfilBaseEditable').hidden = estado == null

    const fuente = document.getElementById('perfilBaseFuente')
    const conAjustes = carpetasPb.filter(c => c.tieneAjustes)
    fuente.replaceChildren(...conAjustes.map(c => Object.assign(document.createElement('option'), { value: c.id, textContent: `${c.nombre} (${c.mc ?? '?'})` })))
    if(conAjustes.length === 0){
        fuente.append(Object.assign(document.createElement('option'), { value: '', textContent: tPb('sinFuentes') }))
    }
    fuente.disabled = conAjustes.length === 0
    document.getElementById('perfilBaseTomar').disabled = conAjustes.length === 0

    const destino = document.getElementById('perfilBaseDestino')
    destino.replaceChildren(...carpetasPb.map(c => Object.assign(document.createElement('option'), { value: c.id, textContent: `${c.nombre} (${c.mc ?? '?'})` })))

    if(estado != null){
        crearEditorAjustes(document.getElementById('perfilBaseEditor'), { carpeta: PerfilBase.dir(), esPerfil: true, jars: jarsDeTodo })
    }
    mensajePb('')
}

document.getElementById('perfilBaseOfrecer').addEventListener('change', e => {
    ConfigManager.setPerfilBaseOfrecer(e.target.checked)
    ConfigManager.save()
})

document.getElementById('perfilBaseTomar').addEventListener('click', async () => {
    const c = carpetasPb.find(x => x.id === document.getElementById('perfilBaseFuente').value)
    if(c == null){
        return
    }
    try {
        await PerfilBase.guardarDesde(c.dir, { nombre: c.nombre, mc: c.mc })
        await refrescarPerfilBase()
        mensajePb(tPb('tomado', { nombre: c.nombre }))
    } catch(err) {
        loggerPb.error('No se pudo guardar el perfil base.', err)
        mensajePb(tPb('error'), true)
    }
})

document.getElementById('perfilBaseAplicar').addEventListener('click', () => {
    const c = carpetasPb.find(x => x.id === document.getElementById('perfilBaseDestino').value)
    if(c == null){
        return
    }
    setOverlayContent(tPb('aplicarTitulo'), tPb('aplicarTexto', { nombre: escapeImportHtml(c.nombre) }), tPb('aplicarSi'), tPb('aplicarNo'))
    setOverlayHandler(async () => {
        toggleOverlay(false)
        try {
            const r = await PerfilBase.aplicar(c.dir, { forzar: true })
            mensajePb(r.respaldo ? tPb('aplicadoRespaldo', { nombre: c.nombre }) : tPb('aplicado', { nombre: c.nombre }))
        } catch(err) {
            loggerPb.error('No se pudo aplicar el perfil base.', err)
            mensajePb(tPb('error'), true)
        }
        setOverlayHandler(null)
        setDismissHandler(null)
    })
    setDismissHandler(() => {
        toggleOverlay(false)
        setOverlayHandler(null)
        setDismissHandler(null)
    })
    toggleOverlay(true, true)
})

/**
 * "Usar estos ajustes como base" desde la vista de una instancia o de un servidor.
 */
async function usarComoPerfilBase(c){
    try {
        await PerfilBase.guardarDesde(c.dir, { nombre: c.nombre, mc: c.mc })
        setOverlayContent(tPb('usadoTitulo'), tPb('usadoTexto', { nombre: escapeImportHtml(c.nombre) }), Lang.queryJS('inicio.entendido'))
    } catch(err) {
        if(err.sinAjustes){
            setOverlayContent(tPb('sinAjustesTitulo'), tPb('sinAjustesTexto', { nombre: escapeImportHtml(c.nombre) }), Lang.queryJS('inicio.entendido'))
        } else {
            loggerPb.error('No se pudo guardar el perfil base.', err)
            setOverlayContent(tPb('errorTitulo'), tPb('error'), Lang.queryJS('inicio.entendido'))
        }
    }
    setOverlayHandler(null)
    toggleOverlay(true)
}

// settings.ejs se carga antes que landing.ejs: los botones de las vistas, al final.
document.addEventListener('DOMContentLoaded', () => {
    document.querySelector('#seccionInstancia [data-accion="perfilBase"]').addEventListener('click', () => {
        const inst = Instancias.obtener(instanciaAbierta)
        if(inst){
            usarComoPerfilBase({ nombre: inst.nombre, mc: inst.mc, dir: Instancias.carpeta(inst.id) })
        }
    })
    document.querySelector('#seccionServidor [data-accion="perfilBase"]').addEventListener('click', () => {
        const serv = servidorPorId(idVista())
        if(serv){
            usarComoPerfilBase({ nombre: serv.rawServer.name, mc: serv.rawServer.minecraftVersion, dir: require('path').join(ConfigManager.getInstanceDirectory(), serv.rawServer.id) })
        }
    })
})
