/**
 * La vista principal del launcher: barra lateral, Inicio, Servidores, Mis instancias,
 * la vista de cada servidor e instancia, el perfil y el diálogo para crear instancias.
 *
 * Los servidores llegan del distribution.json (el servidor decide cuáles ve cada uno).
 * Los datos de presentación (loader, banner, color, estado y paneles) vienen aparte
 * en servidores-extra.json y las noticias en noticias.json. Si algo falla se muestran
 * valores por defecto y el launcher sigue andando.
 */
const { getStatus: pingLegacy, getStatusModerno } = require('./assets/js/serverstatus')
const { SHELL_OPCODE }            = require('./assets/js/ipcconstants')
const ModsJar                     = require('./assets/js/modsjar')
const fsInicio                    = require('fs-extra')
const pathInicio                  = require('path')
const { pathToFileURL }           = require('url')
const Servidor                    = require('./assets/js/servidor')
const Markdown                    = require('./assets/js/markdown')
const Modrinth                    = require('./assets/js/modrinth')

const IMG           = 'assets/images/potato'
const loggerInicio  = LoggerUtil.getLogger('Inicio')

let distroInicio = null
let extrasServidores = {}
let estadosServidores = {}
let noticiasCache = []
let seccionActual = 'inicio'
let seccionAnterior = 'inicio'
let instanciaAbierta = null

const tInicio = (k, p) => Lang.queryJS('inicio.' + k, p)

/* ---------- Íconos de loader (pixel art 8×8) ---------- */

const ICONOS_LOADER = {
    vanilla: '<svg viewBox="0 0 8 8" shape-rendering="crispEdges" aria-hidden="true"><rect width="8" height="8" fill="#8b5a2b"/><rect width="8" height="2" fill="#6cc04a"/><rect y="2" width="1" height="1" fill="#6cc04a"/><rect x="2" y="2" width="2" height="1" fill="#6cc04a"/><rect x="5" y="2" width="1" height="1" fill="#6cc04a"/><rect x="7" y="2" width="1" height="2" fill="#6cc04a"/><rect x="1" width="1" height="1" fill="#58a535"/><rect x="5" y="1" width="1" height="1" fill="#58a535"/><rect x="1" y="4" width="1" height="1" fill="#6b431f"/><rect x="4" y="5" width="1" height="1" fill="#6b431f"/><rect x="6" y="6" width="1" height="1" fill="#6b431f"/><rect x="2" y="7" width="1" height="1" fill="#a9733d"/><rect x="5" y="3" width="1" height="1" fill="#a9733d"/></svg>',
    fabric: '<svg viewBox="0 0 8 8" shape-rendering="crispEdges" aria-hidden="true"><rect width="8" height="8" fill="#e3d6b4"/><rect width="4" height="4" fill="#cdbb8f"/><rect x="4" y="4" width="4" height="4" fill="#cdbb8f"/><rect x="1" y="1" width="2" height="2" fill="#e3d6b4"/><rect x="5" y="5" width="2" height="2" fill="#e3d6b4"/><rect y="7" width="8" height="1" fill="#a99568"/></svg>',
    forge: '<svg viewBox="0 0 8 8" shape-rendering="crispEdges" aria-hidden="true"><rect y="2" width="8" height="1" fill="#7d848c"/><rect x="1" y="3" width="6" height="1" fill="#5b6168"/><rect x="3" y="4" width="2" height="1" fill="#5b6168"/><rect x="2" y="5" width="4" height="1" fill="#5b6168"/><rect x="1" y="6" width="6" height="1" fill="#454a50"/><rect y="2" width="2" height="1" fill="#9aa1a8"/></svg>',
    neoforge: '<svg viewBox="0 0 8 8" shape-rendering="crispEdges" aria-hidden="true"><rect y="2" width="8" height="1" fill="#e2a15a"/><rect x="1" y="3" width="6" height="1" fill="#c47a35"/><rect x="3" y="4" width="2" height="1" fill="#c47a35"/><rect x="2" y="5" width="4" height="1" fill="#c47a35"/><rect x="1" y="6" width="6" height="1" fill="#9a5a24"/><rect y="2" width="2" height="1" fill="#f2c48a"/></svg>'
}

const ICONO_PAPELERA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>'

/* ---------- Utilidades ---------- */

function el(tag, clase, texto){
    const e = document.createElement(tag)
    if(clase){
        e.className = clase
    }
    if(texto != null){
        e.textContent = texto
    }
    return e
}

async function pedirJson(url){
    const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(10000) })
    if(!res.ok){
        throw new Error(`HTTP ${res.status}`)
    }
    return res.json()
}

async function abrirCarpeta(carpeta){
    await fsInicio.ensureDir(carpeta)
    shell.openPath(carpeta)
}

async function aLaPapelera(ruta){
    const res = await ipcRenderer.invoke(SHELL_OPCODE.TRASH_ITEM, ruta)
    if(!res.result){
        loggerInicio.error('No se pudo mandar a la papelera.', ruta, res.error)
    }
    return res.result
}

function confirmar(titulo, texto, si, alAceptar){
    setOverlayContent(titulo, texto, si, tInicio('cancelar'))
    setOverlayHandler(() => {
        toggleOverlay(false)
        alAceptar()
    })
    setDismissHandler(() => toggleOverlay(false))
    toggleOverlay(true, true)
}

function mostrarError(titulo, texto){
    setOverlayContent(titulo, `<img class="overlayMascota" src="${IMG}/mascota-error.png" alt="">${texto}`, tInicio('entendido'))
    setOverlayHandler(null)
    toggleOverlay(true)
}

function nombreLoader(id){
    return Instancias.LOADERS[id]?.nombre ?? id
}

function chipLoader(loader, version){
    const c = el('span', 'chip chipLoader', `${nombreLoader(loader)} ${version ?? ''}`.trim())
    c.setAttribute('loader', loader)
    return c
}

function vacio(texto){
    const v = el('div', 'listaVacia')
    const img = el('img')
    img.src = `${IMG}/mascota-vacio.png`
    img.alt = ''
    v.append(img, el('p', null, texto))
    return v
}

/**
 * Pestañas: los botones [role=tab] y los .pestana de un mismo data-grupo.
 */
function elegirPestana(grupo, pestana){
    for(const b of document.querySelectorAll(`.pestanas[data-grupo="${grupo}"] [role="tab"]`)){
        b.setAttribute('aria-selected', b.dataset.pestana === pestana ? 'true' : 'false')
    }
    for(const p of document.querySelectorAll(`.pestana[data-grupo="${grupo}"]`)){
        p.hidden = p.dataset.pestana !== pestana
    }
}
for(const barra of document.querySelectorAll('.pestanas')){
    for(const b of barra.querySelectorAll('[role="tab"]')){
        b.addEventListener('click', () => {
            elegirPestana(barra.dataset.grupo, b.dataset.pestana)
            if(barra.dataset.grupo === 'instancia' && b.dataset.pestana === 'mods' && Instancias.obtener(instanciaAbierta)?.loader !== 'vanilla'){
                cargarModsInstancia()
            }
            if(barra.dataset.grupo === 'servidor' && b.dataset.pestana === 'mods'){
                modsExtraServidor.cargar()
            }
            if(b.dataset.pestana === 'ajustes'){
                abrirAjustesJuego(barra.dataset.grupo)
            }
        })
    }
}

/**
 * Pestaña "Ajustes del juego" de la instancia o el servidor abierto: se arma de
 * nuevo cada vez, leyendo el options.txt de ese momento.
 */
function abrirAjustesJuego(grupo){
    const path = require('path')
    const NombresTeclas = require('./assets/js/nombresteclas')
    if(grupo === 'instancia'){
        if(instanciaAbierta != null){
            const carpeta = Instancias.carpeta(instanciaAbierta)
            const inst = Instancias.obtener(instanciaAbierta)
            crearEditorAjustes(document.getElementById('ajustesInstancia'), {
                carpeta,
                jars: () => NombresTeclas.jarsDe(path.join(carpeta, 'mods')),
                alUsarComoBase: () => usarComoPerfilBase({ nombre: inst.nombre, mc: inst.mc, dir: carpeta })
            })
        }
    } else if(grupo === 'servidor'){
        const serv = servidorPorId(idVista())
        if(serv){
            const carpeta = path.join(ConfigManager.getInstanceDirectory(), serv.rawServer.id)
            crearEditorAjustes(document.getElementById('ajustesServidor'), {
                carpeta,
                jars: async () => [...jarsDeServidor(serv), ...await NombresTeclas.jarsDe(path.join(carpeta, 'mods'))],
                alUsarComoBase: () => usarComoPerfilBase({ nombre: serv.rawServer.name, mc: serv.rawServer.minecraftVersion, dir: carpeta })
            })
        }
    }
}

/** Rutas de los mods (jar) que trae un servidor en la distribution. */
function jarsDeServidor(serv){
    const tipos = ['ForgeMod', 'FabricMod', 'LiteMod']
    const rutas = []
    const recorrer = mods => {
        for(const m of mods){
            if(tipos.includes(m.rawModule.type)){
                rutas.push(m.getPath())
            }
            recorrer(m.subModules ?? [])
        }
    }
    recorrer(serv.modules)
    return rutas
}

/**
 * Botones para abrir las subcarpetas de una instancia o servidor.
 */
function pintarCarpetas(contenedor, base, nombres){
    contenedor.replaceChildren()
    for(const n of nombres){
        const b = el('button', 'botonCarpeta')
        b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6a2 2 0 012-2h4l2 2h8a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2z"/></svg>'
        b.append(el('span', 'carpetaNombre', tInicio('carpeta.' + n)), el('span', 'carpetaRuta', n))
        b.addEventListener('click', () => abrirCarpeta(pathInicio.join(base, n)))
        contenedor.append(b)
    }
}

/* ---------- Servidores: datos ---------- */

function loaderDeServidor(serv){
    const extra = extrasServidores[serv.rawServer.id]
    if(extra?.loader){
        return extra.loader
    }
    const tipos = serv.modules.map(m => m.rawModule.type)
    if(tipos.includes('ForgeHosted') || tipos.includes('Forge')){
        return 'forge'
    }
    if(tipos.includes('Fabric')){
        return 'fabric'
    }
    return 'vanilla'
}

/**
 * Paneles de la vista del servidor (servidores-extra.json → paneles).
 */
function panelesDe(id){
    const paneles = extrasServidores[id]?.paneles
    if(Array.isArray(paneles)){
        return paneles.filter(p => p && typeof p.tipo === 'string')
    }
    return [{ tipo: 'estado' }, { tipo: 'jugadores' }, { tipo: 'noticias' }]
}

/**
 * El banner sale de servidores-extra.json; sin banner, la tarjeta genérica.
 */
const bannersElegidos = {}

/**
 * background-image del servidor: el banner (desde la caché si ya se bajó) y,
 * debajo, el arte local por si no carga (sin conexión y sin caché).
 */
function fondoServidor(id){
    return `url('${Servidor.imagen(arteServidor(id))}'), url('${IMG}/tarjeta-generica.jpg')`
}

function arteServidor(id){
    const extra = extrasServidores[id]
    // Con varios banners, uno al azar que se mantiene toda la sesión.
    const lista = Array.isArray(extra?.banners) ? extra.banners.filter(b => typeof b === 'string' && b) : []
    if(lista.length > 0){
        if(!lista.includes(bannersElegidos[id])){
            bannersElegidos[id] = lista[Math.floor(Math.random() * lista.length)]
        }
        return bannersElegidos[id]
    }
    if(extra?.banner){
        return extra.banner
    }
    return `${IMG}/tarjeta-generica.jpg`
}

/**
 * Estado que se muestra de un servidor: el de servidores-extra.json manda;
 * si está "abierto" se le pregunta al servidor si está en línea.
 */
function estadoServidor(id){
    const extra = extrasServidores[id]?.estado ?? 'abierto'
    const ping = estadosServidores[id]
    // mc.potatox.me no respondió: el servidor del admin está apagado o sin conexión.
    if(Servidor.estado.alcanzable === false && !ping?.online && extra !== 'cerrado'){
        return { clave: 'sinConexion', texto: tInicio('estado.sinConexion') }
    }
    if(extra !== 'abierto'){
        return { clave: extra, texto: tInicio('estado.' + extra) }
    }
    if(ping == null){
        return { clave: 'cargando', texto: tInicio('estado.cargando') }
    }
    if(ping.online){
        return { clave: 'enLinea', texto: tInicio('estado.enLinea', { jugadores: ping.onlinePlayers, max: ping.maxPlayers }) }
    }
    return { clave: 'apagado', texto: tInicio('estado.apagado') }
}

/** Explicación del estado, para el texto al pasar el mouse. */
function ayudaEstado(clave){
    try {
        return Lang.queryJS('inicio.estadoAyuda.' + clave)
    } catch(_err) {
        return ''
    }
}

/**
 * JUGAR de un servidor apagado o cerrado: se ve como botón secundario y explica
 * por qué (igual deja jugar, con un aviso antes).
 */
function marcarJugar(boton, id){
    if(boton == null){
        return
    }
    const clave = id != null ? estadoServidor(id).clave : null
    const fuera = ['apagado', 'cerrado', 'sinConexion', 'proximamente'].includes(clave)
    boton.toggleAttribute('servidorFuera', fuera)
    boton.title = fuera ? ayudaEstado(clave) : ''
}

function chipEstado(id){
    const e = estadoServidor(id)
    const c = el('span', 'chipEstado')
    c.setAttribute('estado', e.clave)
    c.title = ayudaEstado(e.clave)
    c.append(el('span', 'punto'), document.createTextNode(e.texto))
    return c
}

async function pingServidor(s){
    try {
        return await getStatusModerno(s.hostname, s.port)
    } catch(_err) {
        try {
            return { ...await pingLegacy(s.hostname, s.port), jugadores: [] }
        } catch(_err2) {
            return { online: false, jugadores: [] }
        }
    }
}

/* ---------- Navegación ---------- */

function irA(seccion){
    if(seccion !== seccionActual && ['inicio', 'servidores', 'instancias', 'noticias'].includes(seccionActual)){
        seccionAnterior = seccionActual
    }
    seccionActual = seccion
    for(const s of document.querySelectorAll('#contenido > .seccion')){
        s.hidden = s.dataset.seccion !== seccion
    }
    for(const b of document.querySelectorAll('#barraLateral [data-seccion]')){
        const activo = b.dataset.seccion === seccion
            || (seccion === 'servidor' && b.dataset.seccion === 'servidores')
            || (seccion === 'instancia' && b.dataset.seccion === 'instancias')
        if(activo){
            b.setAttribute('aria-current', 'page')
        } else {
            b.removeAttribute('aria-current')
        }
    }
    document.getElementById('contenido').scrollTop = 0
    if(seccion === 'noticias' && typeof alEntrarNoticias === 'function'){
        alEntrarNoticias()
    }
    if(seccion === 'perfil'){
        refrescarPerfil()
    } else if(perfilVisor != null){
        perfilVisor.renderPaused = true
    }
}

for(const b of document.querySelectorAll('#barraLateral [data-seccion]')){
    b.addEventListener('click', () => irA(b.dataset.seccion))
}
for(const b of document.querySelectorAll('[data-volver]')){
    b.addEventListener('click', () => irA(seccionAnterior))
}
for(const b of document.querySelectorAll('[data-accion="crear"]')){
    b.addEventListener('click', () => abrirCrear())
}

// Soltar un archivo fuera de la zona de mods no debe navegar a él.
document.addEventListener('dragover', e => e.preventDefault())
document.addEventListener('drop', e => e.preventDefault())

/* ---------- Saludo y continuar ---------- */

function pintarSaludo(){
    const acc = ConfigManager.getSelectedAccount()
    document.getElementById('saludoTitulo').textContent = acc?.displayName
        ? tInicio('saludo', { nombre: acc.displayName })
        : tInicio('saludoSinNombre')
}

function objetivoContinuar(){
    const sel = ConfigManager.getUltimaSeleccion()
    if(sel?.tipo === 'instancia' && Instancias.obtener(sel.id) != null){
        return sel
    }
    if(sel?.tipo === 'servidor' && distroInicio?.getServerById(sel.id) != null){
        return sel
    }
    // Primera vez: el servidor principal.
    const principal = distroInicio?.getMainServer()
    return principal ? { tipo: 'servidor', id: principal.rawServer.id } : null
}

function pintarContinuar(){
    const banner = document.getElementById('continuar')
    const obj = objetivoContinuar()
    if(obj == null){
        banner.style.display = 'none'
        return
    }
    banner.style.display = ''
    const arte = banner.querySelector('.bannerArte')
    const chips = banner.querySelector('.bannerChips')
    const nombre = banner.querySelector('.bannerNombre')
    const ver = banner.querySelector('[data-accion="ver"]')
    chips.replaceChildren()

    if(obj.tipo === 'servidor'){
        const serv = distroInicio.getServerById(obj.id)
        nombre.textContent = serv.rawServer.name
        arte.style.backgroundImage = fondoServidor(obj.id)
        banner.style.setProperty('--acento', extrasServidores[obj.id]?.colorAcento ?? 'transparent')
        chips.append(chipLoader(loaderDeServidor(serv), serv.rawServer.minecraftVersion), chipEstado(obj.id))
        ver.textContent = tInicio('verServidor')
        ver.onclick = () => abrirServidor(obj.id)
        banner.querySelector('[data-accion="jugar"]').onclick = () => {
            seleccionarServidor(obj.id)
            lanzarServidor()
        }
        marcarJugar(banner.querySelector('[data-accion="jugar"]'), obj.id)
    } else {
        const inst = Instancias.obtener(obj.id)
        nombre.textContent = inst.nombre
        arte.style.backgroundImage = `url('${IMG}/fondo-carga.jpg')`
        banner.style.setProperty('--acento', 'transparent')
        chips.append(chipLoader(inst.loader, inst.mc))
        ver.textContent = tInicio('verInstancia')
        ver.onclick = () => abrirInstancia(obj.id)
        banner.querySelector('[data-accion="jugar"]').onclick = () => lanzarInstancia(obj.id)
        marcarJugar(banner.querySelector('[data-accion="jugar"]'), null)
    }
}

/* ---------- Noticias ---------- */

function fechaCorta(iso){
    const d = new Date(iso + (iso.length === 10 ? 'T12:00:00' : ''))
    return isNaN(d) ? iso : d.toLocaleDateString(Lang.idiomaElegido() === 'en_US' ? 'en' : 'es', { day: 'numeric', month: 'short', year: 'numeric' })
}

function tarjetaNoticia(n){
    // Toda la tarjeta se abre: la noticia completa va en un modal.
    const tarjeta = el('button', 'tarjetaNoticia')
    tarjeta.title = tInicio('noticiaLeer')
    const img = el('img', 'noticiaImagen')
    img.alt = ''
    img.src = n.imagen ? Servidor.imagen(n.imagen) : `${IMG}/noticia-default.jpg`
    img.onerror = () => {
        img.onerror = null
        img.src = `${IMG}/noticia-default.jpg`
    }
    const textos = el('div', 'noticiaTextos')
    if(n.etiqueta){
        textos.append(el('span', 'noticiaEtiqueta', n.etiqueta))
    }
    textos.append(el('span', 'noticiaTitulo', n.titulo ?? ''))
    const meta = [n.fecha ? fechaCorta(n.fecha) : null, n.resumen].filter(Boolean).join(' · ')
    textos.append(el('span', 'noticiaResumen', meta))
    textos.append(el('span', 'noticiaLeer', tInicio('noticiaLeer')))
    tarjeta.append(img, textos)
    tarjeta.addEventListener('click', () => abrirNoticia(n, seccionActual))
    return tarjeta
}

async function cargarNoticias(){
    const bloque = document.getElementById('bloqueNoticias')
    const lista = document.getElementById('listaNoticias')
    // Sin servidor se muestran las últimas que se bajaron.
    const { datos } = await Servidor.leerJson('noticias.json')
    const conocidas = noticiasCache.length > 0 ? new Set(noticiasCache.map(idNoticia)) : null
    noticiasCache = Array.isArray(datos?.noticias) ? datos.noticias : []
    // Noticia nueva desde la última vez que se bajaron (no al abrir el launcher).
    const nuevas = conocidas ? noticiasCache.filter(n => !conocidas.has(idNoticia(n))) : []
    if(nuevas.length === 1){
        notificar(tInicio('avisos.noticiaTitulo'), nuevas[0].titulo ?? '', () => irA('noticias'))
    } else if(nuevas.length > 1){
        notificar(tInicio('avisos.noticiasTitulo', { n: nuevas.length }), nuevas.map(n => n.titulo).filter(Boolean).join(' · '), () => irA('noticias'))
    }
    // En Inicio solo las 3 más recientes: el resto está en el apartado Noticias.
    const recientes = [...noticiasCache].sort((a, b) => String(b.fecha ?? '').localeCompare(String(a.fecha ?? ''))).slice(0, 3)
    lista.replaceChildren(...recientes.map(tarjetaNoticia))
    bloque.style.display = noticiasCache.length > 0 ? '' : 'none'
    pintarNoticias()
    if(seccionActual === 'servidor'){
        pintarPaneles()
    }
}

/* ---------- Servidores: tarjetas ---------- */

function seleccionarServidor(id){
    if(ConfigManager.getSelectedServer() !== id){
        updateSelectedServer(distroInicio.getServerById(id))
    }
}

function tarjetaServidor(serv){
    const id = serv.rawServer.id
    const t = el('button', 'tarjetaServidor')
    t.style.setProperty('--acento', extrasServidores[id]?.colorAcento ?? '#6CC04A')
    if(ConfigManager.getUltimaSeleccion()?.id === id){
        t.setAttribute('ultima', '')
    }
    const arte = el('div', 'tarjetaArte')
    arte.style.backgroundImage = fondoServidor(id)
    if(serv.rawServer.icon){
        const icono = el('img', 'tarjetaIcono')
        icono.src = Servidor.imagen(serv.rawServer.icon)
        icono.alt = ''
        icono.onerror = () => icono.remove()
        arte.append(icono)
    }
    const cuerpo = el('div', 'tarjetaCuerpo')
    cuerpo.append(el('span', 'tarjetaNombre', serv.rawServer.name))
    const fila = el('div', 'tarjetaFila')
    fila.append(chipLoader(loaderDeServidor(serv), serv.rawServer.minecraftVersion), chipEstado(id))
    cuerpo.append(fila)
    t.append(arte, cuerpo)
    t.addEventListener('click', () => abrirServidor(id))
    return t
}

/**
 * Servidores "próximamente" que vienen solo en servidores-extra.json (no en la
 * distribution): se muestran con su banner y su info, sin Jugar ni descargas.
 */
function servidoresSoloVista(){
    const reales = new Set((distroInicio?.servers ?? []).map(s => s.rawServer.id))
    return Object.entries(extrasServidores)
        .filter(([id, e]) => e?.estado === 'proximamente' && !reales.has(id))
        .map(([id, e]) => ({
            soloVista: true,
            rawServer: {
                id,
                name: typeof e.nombre === 'string' && e.nombre ? e.nombre : id,
                icon: e.icono ?? null,
                minecraftVersion: e.version ?? '',
                description: e.descripcion ?? '',
                address: ''
            },
            modules: []
        }))
}

function servidoresMostrados(){
    return [...(distroInicio?.servers ?? []), ...servidoresSoloVista()]
}

function servidorPorId(id){
    return distroInicio?.getServerById(id) ?? servidoresSoloVista().find(s => s.rawServer.id === id) ?? null
}

/** El servidor que se está mirando (puede ser uno "próximamente" sin distribution). */
let servidorVista = null
const idVista = () => servidorVista ?? ConfigManager.getSelectedServer()

function pintarServidores(){
    const servidores = servidoresMostrados()
    // En Inicio, sin servidores (por ejemplo, una cuenta sin acceso a ninguno) no se muestra el bloque.
    document.getElementById('inicioServidores').closest('.bloque').hidden = servidores.length === 0
    for(const contenedor of [document.getElementById('inicioServidores'), document.getElementById('listaServidores')]){
        contenedor.replaceChildren()
        if(servidores.length === 0){
            contenedor.append(vacio(tInicio(Servidor.estado.alcanzable === false ? 'sinServidoresConexion' : 'sinServidores')))
        }
        for(const s of servidores){
            contenedor.append(tarjetaServidor(s))
        }
    }
}

async function pingTodos(){
    avisoConexion('sinInternet', Servidor.estado.alcanzable === false)
    const servidores = distroInicio?.servers ?? []
    await Promise.all(servidores.map(async s => {
        const antes = estadosServidores[s.rawServer.id]
        const ahora = await pingServidor(s)
        estadosServidores[s.rawServer.id] = ahora
        // Aviso solo cuando pasa de apagado a encendido (no en la primera revisión).
        if(antes != null && antes.online === false && ahora.online === true){
            notificar(tInicio('avisos.servidorTitulo', { nombre: s.rawServer.name }), tInicio('avisos.servidorTexto'), () => abrirServidor(s.rawServer.id))
        }
    }))
    pintarServidores()
    pintarContinuar()
    if(seccionActual === 'servidor'){
        pintarVistaServidor()
    }
}

/* ---------- Vista de servidor y sus paneles ---------- */

function abrirServidor(id){
    servidorVista = id
    // Solo los servidores de verdad pasan a ser el elegido para jugar.
    if(distroInicio?.getServerById(id) != null){
        seleccionarServidor(id)
    }
    elegirPestana('servidor', 'resumen')
    pintarVistaServidor()
    irA('servidor')
}

function panelBase(titulo, clase){
    const p = el('section', 'panelServidor' + (clase ? ' ' + clase : ''))
    if(titulo){
        p.append(el('h3', null, titulo))
    }
    return p
}

function filaDato(etiqueta, valor){
    const f = el('div', 'filaDato')
    f.append(el('span', 'datoEtiqueta', etiqueta), el('span', 'datoValor', valor))
    return f
}

/**
 * Tipos de panel que entiende el launcher. Un tipo desconocido se ignora,
 * así el servidor puede agregar tipos nuevos sin romper launchers viejos.
 */
const PANELES = {
    estado(p, serv){
        const id = serv.rawServer.id
        const ping = estadosServidores[id]
        const panel = panelBase(p.titulo ?? tInicio('panel.estado'))
        panel.append(chipEstado(id))
        if(ping?.online){
            panel.append(filaDato(tInicio('panel.jugadores'), `${ping.onlinePlayers}/${ping.maxPlayers}`))
            if(ping.version){
                panel.append(filaDato(tInicio('panel.version'), ping.version))
            }
        }
        panel.append(filaDato(tInicio('panel.direccion'), serv.rawServer.address))
        if(ping?.motd){
            panel.append(el('p', 'panelMotd', ping.motd))
        }
        return panel
    },
    jugadores(p, serv){
        const ping = estadosServidores[serv.rawServer.id]
        // Apagado o cerrado: "Nadie conectado" no aporta nada (el estado ya lo dice).
        if(!ping?.online){
            return null
        }
        const panel = panelBase(p.titulo ?? tInicio('panel.conectados'))
        const lista = ping?.jugadores ?? []
        if(lista.length > 0){
            const caras = el('div', 'listaCaras')
            for(const j of lista){
                const c = el('span', 'cara')
                const img = el('img')
                img.src = `https://mc-heads.net/avatar/${encodeURIComponent(j.id || j.name)}/32`
                img.alt = ''
                c.append(img, el('span', null, j.name))
                caras.append(c)
            }
            panel.append(caras)
        } else {
            // El mismo aviso en todos los servidores: apagado, cerrado o sin gente.
            const hayGente = ping?.online && Number(ping.onlinePlayers) > 0
            const aviso = el('div', 'avisoJugadores')
            aviso.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/></svg>'
            aviso.append(el('span', null, hayGente ? tInicio('panel.listaOculta', { n: ping.onlinePlayers }) : tInicio('panel.nadie')))
            panel.append(aviso)
        }
        return panel
    },
    noticias(p, serv){
        const panel = panelBase(p.titulo ?? tInicio('noticias'), 'anchoCompleto')
        const lista = el('div', 'grillaNoticias')
        panel.append(lista)
        const pintar = noticias => {
            const max = Number.isInteger(p.max) ? p.max : 4
            lista.replaceChildren(...noticias.slice(0, max).map(tarjetaNoticia))
            panel.hidden = noticias.length === 0
        }
        if(p.url){
            panel.hidden = true
            pedirJson(p.url)
                .then(d => pintar(Array.isArray(d.noticias) ? d.noticias : []))
                .catch(err => loggerInicio.warn('Panel de noticias:', err.message))
        } else {
            // Solo las de este servidor; las del launcher (sin "servidor") van en Inicio.
            pintar(noticiasCache.filter(n => n.servidor === serv.rawServer.id))
        }
        return panel
    },
    link(p){
        if(!p.url){
            return null
        }
        const panel = panelBase(p.titulo ?? '')
        if(p.texto){
            panel.append(el('p', 'textoSuave', p.texto))
        }
        const a = el('a', 'botonSecundario', p.boton ?? tInicio('panel.abrir'))
        a.href = p.url
        panel.append(a)
        return panel
    },
    texto(p){
        if(!p.texto){
            return null
        }
        const panel = panelBase(p.titulo ?? '', p.ancho === 'completo' ? 'anchoCompleto' : '')
        panel.append(el('p', 'panelTexto', p.texto))
        return panel
    }
}

function pintarPaneles(){
    const id = idVista()
    const serv = servidorPorId(id)
    if(serv == null){
        return
    }
    const cont = document.getElementById('panelesServidor')
    cont.replaceChildren()
    // Un servidor "próximamente" solo muestra sus textos, links y noticias.
    const tipos = serv.soloVista ? ['texto', 'link', 'noticias'] : null
    for(const p of panelesDe(id).filter(x => tipos == null || tipos.includes(x.tipo))){
        const fn = PANELES[p.tipo]
        if(fn == null){
            loggerInicio.debug('Tipo de panel desconocido:', p.tipo)
            continue
        }
        try {
            const panel = fn(p, serv)
            if(panel != null){
                cont.append(panel)
            }
        } catch(err) {
            loggerInicio.warn('No se pudo armar el panel', p.tipo, err)
        }
    }
}

/**
 * Mods del servidor con su nombre y versión reales (leídos del jar, si ya se
 * bajó). Los opcionales se pueden prender y apagar aquí mismo.
 */
let pedidoModsServidor = 0
function pintarModsServidor(serv){
    const cont = document.getElementById('servidorMods')
    const buscar = document.getElementById('servidorModsBuscar')
    cont.replaceChildren()
    const tipos = ['ForgeMod', 'FabricMod', 'LiteMod']
    const mods = serv.modules.filter(m => tipos.includes(m.rawModule.type))
    buscar.hidden = mods.length < 12
    buscar.value = ''
    if(mods.length === 0){
        cont.append(vacio(tInicio('modsServidorVacio')))
        return
    }
    const id = serv.rawServer.id
    const pedido = ++pedidoModsServidor
    const filas = []
    for(const m of mods){
        const fila = el('div', 'filaMod')
        const textos = el('div', 'modTextos')
        const nombre = el('span', 'modNombre', m.rawModule.name ?? m.rawModule.id)
        const version = el('span', 'modVersion', m.getRequired().value ? '' : tInicio('modOpcional'))
        textos.append(nombre, version)
        fila.append(textos)
        if(!m.getRequired().value){
            fila.append(interruptorOpcional(id, m, fila))
        }
        fila.dataset.busqueda = (m.rawModule.name ?? '').toLowerCase()
        filas.push({ fila, m, nombre, version })
        cont.append(fila)
    }
    // Nombres de verdad, en segundo plano (el jar puede no estar bajado todavía).
    ;(async () => {
        for(const f of filas){
            if(pedido !== pedidoModsServidor){
                return
            }
            let ruta = null
            try {
                ruta = f.m.getPath()
            } catch(_err) {
                ruta = null
            }
            const info = ruta ? await require('./assets/js/nombresteclas').infoMod(ruta) : { nombre: null, version: null }
            if(info.nombre){
                f.nombre.textContent = info.nombre
                f.nombre.title = f.m.rawModule.name ?? ''
            }
            const partes = [info.version, f.m.getRequired().value ? null : tInicio('modOpcional')].filter(Boolean)
            f.version.textContent = partes.join(' · ')
            f.fila.dataset.busqueda = `${info.nombre ?? ''} ${f.m.rawModule.name ?? ''}`.toLowerCase()
        }
        if(pedido !== pedidoModsServidor){
            return
        }
        const orden = [...filas].sort((x, y) => x.nombre.textContent.localeCompare(y.nombre.textContent, 'es', { sensitivity: 'base' }))
        cont.append(...orden.map(f => f.fila))
        filtrarModsServidor()
    })()
}

function filtrarModsServidor(){
    const q = document.getElementById('servidorModsBuscar').value.trim().toLowerCase()
    for(const fila of document.getElementById('servidorMods').children){
        if(fila.dataset.busqueda != null){
            fila.hidden = q !== '' && !fila.dataset.busqueda.includes(q)
        }
    }
}
document.getElementById('servidorModsBuscar').addEventListener('input', filtrarModsServidor)

/** Interruptor de un mod opcional del servidor (se guarda como en Ajustes → Mods). */
function interruptorOpcional(idServidor, m, fila){
    const clave = m.getVersionlessMavenIdentifier()
    const conf = ConfigManager.getModConfiguration(idServidor)?.mods ?? {}
    const actual = conf[clave]
    const activo = actual == null ? m.getRequired().def !== false : (typeof actual === 'object' ? actual.value : actual)
    fila.toggleAttribute('apagado', !activo)
    const interruptor = el('label', 'interruptor')
    const chk = el('input')
    chk.type = 'checkbox'
    chk.checked = activo
    interruptor.title = activo ? tInicio('modDesactivar') : tInicio('modActivar')
    chk.setAttribute('aria-label', `${m.rawModule.name}: ${interruptor.title}`)
    chk.addEventListener('change', () => {
        const modConf = ConfigManager.getModConfiguration(idServidor) ?? { id: idServidor, mods: {} }
        modConf.mods = modConf.mods ?? {}
        const previo = modConf.mods[clave]
        if(previo != null && typeof previo === 'object'){
            previo.value = chk.checked
        } else {
            modConf.mods[clave] = chk.checked
        }
        ConfigManager.setModConfiguration(idServidor, modConf)
        ConfigManager.save()
        fila.toggleAttribute('apagado', !chk.checked)
        interruptor.title = chk.checked ? tInicio('modDesactivar') : tInicio('modActivar')
    })
    interruptor.append(chk, el('span', 'interruptorRiel'))
    return interruptor
}


function pintarVistaServidor(){
    const id = idVista()
    const serv = servidorPorId(id)
    if(serv == null){
        return
    }
    const seccion = document.getElementById('seccionServidor')
    // "Próximamente" sin distribution: sin Jugar, sin pestañas de Mods ni Carpetas.
    seccion.toggleAttribute('soloVista', serv.soloVista === true)
    if(serv.soloVista){
        elegirPestana('servidor', 'resumen')
    }
    seccion.style.setProperty('--acento', extrasServidores[id]?.colorAcento ?? '#6CC04A')
    document.getElementById('servidorFondo').style.backgroundImage = fondoServidor(id)
    const icono = document.getElementById('servidorIcono')
    icono.hidden = !serv.rawServer.icon
    if(serv.rawServer.icon){
        icono.onerror = () => {
            icono.hidden = true
        }
        icono.src = Servidor.imagen(serv.rawServer.icon)
    }
    document.getElementById('servidorNombre').textContent = serv.rawServer.name
    document.getElementById('servidorChips').replaceChildren(chipLoader(loaderDeServidor(serv), serv.rawServer.minecraftVersion), chipEstado(id))
    marcarJugar(document.getElementById('launch_button'), id)
    // La descripción suele empezar con "Fabric 1.21.1 · …", que ya dice el chip.
    document.getElementById('servidorDescripcion').textContent = sinLoaderAlInicio(serv.rawServer.description ?? '')
    pintarPaneles()
    if(serv.soloVista){
        return
    }
    pintarModsServidor(serv)
    // Sin loader (Vanilla) no hay dónde cargar mods extra.
    const conLoader = loaderDeServidor(serv) !== 'vanilla'
    document.getElementById('bloqueModsExtra').hidden = !conLoader
    if(conLoader && !document.querySelector('.pestana[data-grupo="servidor"][data-pestana="mods"]').hidden){
        modsExtraServidor.cargar()
    }
    pintarCarpetas(document.getElementById('servidorCarpetas'), pathInicio.join(ConfigManager.getInstanceDirectory(), id),
        conLoader
            ? ['mods', 'config', 'saves', 'resourcepacks', 'shaderpacks', 'screenshots']
            : ['config', 'saves', 'resourcepacks', 'shaderpacks', 'screenshots'])
    pintarMundos(document.getElementById('servidorMundos'), pathInicio.join(ConfigManager.getInstanceDirectory(), id), id)
    try {
        ConfigManager.ensureJavaConfig(id, serv.effectiveJavaOptions, serv.rawServer.javaOptions?.ram)
        pintarRendimiento('servidor', id)
    } catch(err) {
        loggerInicio.warn('No se pudo leer la configuración de Java del servidor.', err)
    }
}

/** Saca "Fabric 1.21.1 · " (o "Vanilla 26.3 - ") del principio de una descripción. */
function sinLoaderAlInicio(texto){
    return texto.replace(/^\s*(?:vanilla|fabric|forge|neoforge|quilt)\s+[\d.]+\s*[·\-–—|:]\s*/i, '')
}

/* ---------- Instancias propias: tarjetas ---------- */

function pintarIconoInstancia(contenedor, inst){
    const ruta = Instancias.rutaIcono(inst)
    if(ruta){
        const img = el('img')
        img.alt = ''
        img.src = pathToFileURL(ruta).href + '?v=' + Date.now()
        img.onerror = () => {
            contenedor.innerHTML = ICONOS_LOADER[inst.loader] ?? ICONOS_LOADER.vanilla
        }
        contenedor.replaceChildren(img)
    } else {
        contenedor.innerHTML = ICONOS_LOADER[inst.loader] ?? ICONOS_LOADER.vanilla
    }
}

/** "hace 3 días · 5 h jugadas" (o nada si nunca se jugó). */
function textoUsoInstancia(inst){
    const partes = []
    if(inst.ultimaVez){
        partes.push(haceCuanto(inst.ultimaVez))
    }
    const seg = inst.tiempoJugado ?? 0
    if(seg >= 3600){
        partes.push(tInicio('horasJugadas', { n: Math.round(seg / 360) / 10 }))
    } else if(seg >= 60){
        partes.push(tInicio('minutosJugados', { n: Math.round(seg / 60) }))
    }
    return partes.join(' · ')
}

function haceCuanto(fecha){
    const dias = Math.floor((Date.now() - new Date(fecha).getTime()) / 86400000)
    if(dias <= 0){
        return tInicio('jugadaHoy')
    }
    if(dias === 1){
        return tInicio('jugadaAyer')
    }
    return tInicio('jugadaHace', { n: dias })
}

function tarjetaInstancia(inst, conUso = false){
    const t = el('button', 'tarjetaInstancia')
    const icono = el('span', 'iconoLoader')
    pintarIconoInstancia(icono, inst)
    const textos = el('span', 'instTextos')
    textos.append(el('span', 'instNombre', inst.nombre), el('span', 'instVersion', `${nombreLoader(inst.loader)} ${inst.mc}`))
    const uso = conUso ? textoUsoInstancia(inst) : ''
    if(uso){
        textos.append(el('span', 'instUso', uso))
    }
    t.append(icono, textos)
    t.addEventListener('click', () => abrirInstancia(inst.id))
    t.addEventListener('contextmenu', e => {
        e.preventDefault()
        abrirMenuInstancia(inst, e.clientX, e.clientY, t)
    })
    // Teclado: la tecla de menú o Shift+F10 abren el mismo menú.
    t.addEventListener('keydown', e => {
        if(e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')){
            e.preventDefault()
            const r = t.getBoundingClientRect()
            abrirMenuInstancia(inst, r.left + 20, r.bottom - 6, t)
        }
    })
    return t
}

/* Menú del clic derecho en una instancia. Duplicar y borrar usan los mismos botones
   (y confirmaciones) que la vista de la instancia. */
const menuInstancia = document.getElementById('menuInstancia')
let tarjetaDelMenu = null

function cerrarMenuInstancia(){
    menuInstancia.hidden = true
}

function abrirMenuInstancia(inst, x, y, tarjeta){
    tarjetaDelMenu = tarjeta
    const opciones = [
        ['jugar', () => lanzarInstancia(inst.id)],
        ['abrir', () => abrirInstancia(inst.id)],
        ['carpeta', () => shell.openPath(Instancias.carpeta(inst.id))],
        ['duplicar', () => {
            abrirInstancia(inst.id)
            seccionInstancia.querySelector('[data-accion="duplicar"]').click()
        }],
        ['borrar', () => {
            abrirInstancia(inst.id)
            seccionInstancia.querySelector('[data-accion="borrar"]').click()
        }]
    ]
    menuInstancia.replaceChildren()
    for(const [clave, fn] of opciones){
        const b = el('button', 'itemMenu' + (clave === 'borrar' ? ' itemPeligro' : ''), tInicio('menuInstancia.' + clave))
        b.type = 'button'
        b.setAttribute('role', 'menuitem')
        b.addEventListener('click', () => {
            cerrarMenuInstancia()
            fn()
        })
        if(clave === 'borrar'){
            menuInstancia.append(el('div', 'separadorMenu'))
        }
        menuInstancia.append(b)
    }
    menuInstancia.hidden = false
    // Que no se salga de la ventana.
    const ancho = menuInstancia.offsetWidth
    const alto = menuInstancia.offsetHeight
    menuInstancia.style.left = Math.min(x, window.innerWidth - ancho - 8) + 'px'
    menuInstancia.style.top = Math.min(y, window.innerHeight - alto - 8) + 'px'
    menuInstancia.querySelector('.itemMenu').focus()
}
document.addEventListener('click', e => {
    if(!menuInstancia.hidden && !menuInstancia.contains(e.target)){
        cerrarMenuInstancia()
    }
})
document.addEventListener('scroll', cerrarMenuInstancia, true)
menuInstancia.addEventListener('keydown', e => {
    const items = [...menuInstancia.querySelectorAll('.itemMenu')]
    const i = items.indexOf(document.activeElement)
    if(e.key === 'Escape'){
        cerrarMenuInstancia()
        tarjetaDelMenu?.focus()
    } else if(e.key === 'ArrowDown'){
        e.preventDefault()
        items[(i + 1) % items.length]?.focus()
    } else if(e.key === 'ArrowUp'){
        e.preventDefault()
        items[(i - 1 + items.length) % items.length]?.focus()
    }
})

function tarjetaNueva(){
    const t = el('button', 'tarjetaNueva')
    t.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>'
    t.append(document.createTextNode(tInicio('nuevaInstancia')))
    t.addEventListener('click', () => abrirCrear())
    return t
}

const instanciasBuscar = document.getElementById('instanciasBuscar')
const instanciasOrden = document.getElementById('instanciasOrden')
instanciasOrden.value = ConfigManager.getOrdenInstancias()
instanciasBuscar.addEventListener('input', () => pintarInstancias())
instanciasOrden.addEventListener('change', () => {
    ConfigManager.setOrdenInstancias(instanciasOrden.value)
    ConfigManager.save()
    pintarInstancias()
})

const ORDENES_INSTANCIAS = {
    reciente: (a, b) => (b.ultimaVez ?? b.creada).localeCompare(a.ultimaVez ?? a.creada),
    nombre: (a, b) => a.nombre.localeCompare(b.nombre, undefined, { sensitivity: 'base', numeric: true }),
    jugado: (a, b) => (b.tiempoJugado ?? 0) - (a.tiempoJugado ?? 0),
    version: (a, b) => b.mc.localeCompare(a.mc, undefined, { numeric: true })
}

function pintarInstancias(){
    const lista = Instancias.listar().sort(ORDENES_INSTANCIAS.reciente)
    const enInicio = document.getElementById('inicioInstancias')
    const todas = document.getElementById('listaInstancias')
    enInicio.replaceChildren()
    todas.replaceChildren()
    // Buscador y orden solo en Mis instancias (y solo si hay varias).
    instanciasBuscar.parentElement.hidden = lista.length < 4
    const texto = instanciasBuscar.value.trim().toLowerCase()
    const visibles = lista
        .filter(i => !texto || `${i.nombre} ${nombreLoader(i.loader)} ${i.mc}`.toLowerCase().includes(texto))
        .sort(ORDENES_INSTANCIAS[instanciasOrden.value] ?? ORDENES_INSTANCIAS.reciente)
    if(lista.length === 0){
        todas.append(vacio(tInicio('sinInstancias')))
    } else if(visibles.length === 0){
        todas.append(vacio(tInicio('sinResultadosInstancias')))
    }
    for(const inst of lista.slice(0, 5)){
        enInicio.append(tarjetaInstancia(inst))
    }
    // "Crear instancia" ya está arriba: la tarjeta solo cuando no hay ninguna.
    if(lista.length === 0){
        enInicio.append(tarjetaNueva())
    }
    for(const inst of visibles){
        todas.append(tarjetaInstancia(inst, true))
    }
}

/* ---------- Selector de loader y versiones (crear y editar) ---------- */

/**
 * Arma el selector de loader, versión de Minecraft y versión del loader.
 * Lo usan el diálogo de crear y la pestaña General de cada instancia.
 */
function selectorVersiones({ loaders, version, loaderVersion, campoLoaderVersion, snapshots, error }){
    let loader = 'vanilla'
    let pedido = 0
    let pedidoLoader = 0
    let preferidas = {}

    function llenar(select, opciones, textoVacio, preferida){
        // Si la lista es la misma no se toca: rehacerla cierra el desplegable si está abierto.
        const firma = JSON.stringify([opciones.map(o => o.id), textoVacio, preferida ?? null])
        if(select.dataset.firma === firma){
            return
        }
        select.dataset.firma = firma
        select.replaceChildren()
        if(opciones.length === 0){
            const o = el('option', null, textoVacio)
            o.value = ''
            select.append(o)
            select.disabled = true
            return
        }
        select.disabled = false
        // La versión actual siempre aparece, aunque sea snapshot o ya no se liste.
        if(preferida && !opciones.some(o => o.id === preferida)){
            opciones = [{ id: preferida }, ...opciones]
        }
        for(const op of opciones){
            const etiqueta = op.etiqueta ? tInicio('etiquetaVersion.' + op.etiqueta) : (op.estable === false ? tInicio('inestable') : null)
            const o = el('option', null, etiqueta ? `${op.id} (${etiqueta})` : op.id)
            o.value = op.id
            select.append(o)
        }
        if(preferida){
            select.value = preferida
        }
    }

    function pintarLoaders(){
        loaders.replaceChildren()
        for(const l of Object.values(Instancias.LOADERS)){
            const op = el('label', 'opcionLoader')
            const radio = el('input')
            radio.type = 'radio'
            radio.name = loaders.id
            radio.value = l.id
            radio.disabled = !l.disponible
            radio.checked = l.id === loader
            op.toggleAttribute('elegido', radio.checked)
            op.toggleAttribute('deshabilitado', !l.disponible)
            radio.addEventListener('change', () => {
                loader = l.id
                for(const o of loaders.children){
                    o.toggleAttribute('elegido', o.querySelector('input').value === l.id)
                }
                cargar()
            })
            const icono = el('span', 'iconoLoader')
            icono.innerHTML = ICONOS_LOADER[l.id]
            op.append(radio, icono, el('span', 'opcionNombre', l.nombre))
            if(!l.disponible){
                op.append(el('span', 'chipPronto', tInicio('pronto')))
            }
            loaders.append(op)
        }
    }

    async function cargarLoader(){
        const def = Instancias.LOADERS[loader]
        if(!def.conVersion || !version.value){
            return
        }
        // Cada pedido tiene su número: una respuesta vieja (de otra versión de
        // Minecraft) no pisa la lista de la versión elegida ahora.
        const p = ++pedidoLoader
        const mc = version.value
        llenar(loaderVersion, [], tInicio('cargandoVersiones'))
        try {
            const lista = await def.versionesLoader(mc)
            if(p !== pedidoLoader || mc !== version.value){
                return
            }
            // Las listas vienen de la más nueva a la más vieja. Por defecto, la que marca
            // el loader (la recomendada en Forge) o la estable más nueva.
            const porDefecto = lista.find(o => o.predeterminada)?.id ?? lista.find(o => o.estable !== false)?.id
            llenar(loaderVersion, lista, tInicio('sinVersiones'), preferidas.loaderVersion ?? porDefecto)
        } catch(err) {
            if(p === pedidoLoader){
                llenar(loaderVersion, [], tInicio('sinVersiones'))
                error.textContent = tInicio('errorVersiones')
                error.hidden = false
            }
            throw err
        }
    }

    async function cargar(){
        const p = ++pedido
        const def = Instancias.LOADERS[loader]
        error.hidden = true
        llenar(version, [], tInicio('cargandoVersiones'))
        campoLoaderVersion.hidden = !def.conVersion
        try {
            const lista = await def.versionesMinecraft(snapshots.checked)
            if(p !== pedido){
                return
            }
            llenar(version, lista, tInicio('sinVersiones'), preferidas.mc)
            // Si fallan los loaders, las versiones de Minecraft quedan igual.
            await cargarLoader().catch(err => loggerInicio.warn('No se pudieron cargar los loaders.', err.message))
        } catch(err) {
            loggerInicio.warn('No se pudieron cargar las versiones.', err.message)
            if(p === pedido){
                llenar(version, [], tInicio('sinVersiones'))
                error.textContent = tInicio('errorVersiones')
                error.hidden = false
            }
        }
    }

    version.addEventListener('change', () => {
        preferidas.loaderVersion = null
        cargarLoader().catch(err => loggerInicio.warn(err.message))
    })
    snapshots.addEventListener('change', () => cargar())

    return {
        reiniciar(nuevo = 'vanilla', mc = null, lv = null){
            loader = nuevo
            preferidas = { mc, loaderVersion: lv }
            snapshots.checked = false
            pintarLoaders()
            cargar()
        },
        valor(){
            const def = Instancias.LOADERS[loader]
            return {
                loader,
                mc: version.value,
                loaderVersion: def.conVersion ? loaderVersion.value : null,
                completo: !!version.value && (!def.conVersion || !!loaderVersion.value)
            }
        }
    }
}

/* ---------- Vista de instancia ---------- */

const GB = 1024 * 1024 * 1024
const JVM_DEFECTO = [
    '-XX:+UnlockExperimentalVMOptions',
    '-XX:+UseG1GC',
    '-XX:G1NewSizePercent=20',
    '-XX:G1ReservePercent=20',
    '-XX:MaxGCPauseMillis=50',
    '-XX:G1HeapRegionSize=32M'
]

function ramAGb(valor){
    if(valor == null){
        return 4
    }
    const n = parseFloat(valor)
    return /m$/i.test(valor) ? n / 1024 : n
}

function gbATexto(gb){
    return gb % 1 === 0 ? `${gb}G` : `${Math.round(gb * 1024)}M`
}

const seccionInstancia = document.getElementById('seccionInstancia')
const editor = selectorVersiones({
    loaders: document.getElementById('editLoaders'),
    version: document.getElementById('editVersion'),
    loaderVersion: document.getElementById('editLoaderVersion'),
    campoLoaderVersion: document.getElementById('editLoaderVersionCampo'),
    snapshots: document.getElementById('editSnapshots'),
    error: document.getElementById('editError')
})

function pintarCabezaInstancia(inst){
    pintarIconoInstancia(document.getElementById('instanciaIcono'), inst)
    pintarIconoInstancia(document.getElementById('editIconoVista'), inst)
    document.getElementById('instanciaNombre').textContent = inst.nombre
    const extra = inst.loaderVersion ? ` · ${tInicio('loaderVersion', { version: inst.loaderVersion })}` : ''
    document.getElementById('instanciaVersion').textContent = `${nombreLoader(inst.loader)} ${inst.mc}${extra}`
}

function abrirInstancia(id, pestana = 'general'){
    const inst = Instancias.obtener(id)
    if(inst == null){
        return
    }
    instanciaAbierta = id
    pintarCabezaInstancia(inst)

    // General
    document.getElementById('editNombre').value = inst.nombre
    document.getElementById('editGuardado').hidden = true
    editor.reiniciar(inst.loader, inst.mc, inst.loaderVersion)

    // Sin loader no hay mods, pero sí resource packs y shaders: la pestaña se llama "Contenido".
    const conMods = inst.loader !== 'vanilla'
    document.getElementById('pestanaModsInstancia').textContent = tInicio(conMods ? 'pestanaMods' : 'pestanaContenido')
    seccionInstancia.querySelector('.pestana[data-pestana="mods"]').toggleAttribute('soloPacks', !conMods)

    // Carpetas
    const carpetas = conMods
        ? ['mods', 'saves', 'resourcepacks', 'shaderpacks', 'screenshots', 'logs', 'config']
        : ['saves', 'resourcepacks', 'shaderpacks', 'screenshots', 'logs']
    pintarCarpetas(document.getElementById('instanciaCarpetas'), Instancias.carpeta(id), carpetas)
    pintarMundos(document.getElementById('instanciaMundos'), Instancias.carpeta(id), id)

    // Rendimiento: RAM, Java y argumentos propios (se guardan con el id de la instancia).
    ConfigManager.ensureJavaConfig(id, { suggestedMajor: 17 }, ConfigManager.getRamPorDefecto() != null ? { recommended: ConfigManager.getRamPorDefecto() } : null)
    pintarRendimiento('instancia', id)

    elegirPestana('instancia', pestana)
    if(pestana === 'mods' && conMods){
        cargarModsInstancia()
    }
    irA('instancia')
}

seccionInstancia.querySelector('[data-accion="jugar"]').addEventListener('click', () => lanzarInstancia(instanciaAbierta))

// General: nombre, ícono, loader y versión.
document.getElementById('formEditar').addEventListener('submit', e => {
    e.preventDefault()
    const inst = Instancias.obtener(instanciaAbierta)
    const nombre = document.getElementById('editNombre').value.trim()
    const v = editor.valor()
    const error = document.getElementById('editError')
    if(!nombre || !v.completo){
        error.textContent = tInicio('errorIncompleto')
        error.hidden = false
        return
    }
    const guardar = () => {
        Instancias.actualizar(inst.id, { nombre, mc: v.mc, loader: v.loader, loaderVersion: v.loaderVersion })
        const nueva = Instancias.obtener(inst.id)
        pintarCabezaInstancia(nueva)
        document.getElementById('pestanaModsInstancia').hidden = nueva.loader === 'vanilla'
        document.getElementById('editGuardado').hidden = false
        pintarInstancias()
        pintarContinuar()
    }
    const cambiaVersion = v.mc !== inst.mc || v.loader !== inst.loader || v.loaderVersion !== inst.loaderVersion
    if(cambiaVersion){
        confirmar(tInicio('cambiarVersionTitulo'), tInicio('cambiarVersionTexto'), tInicio('cambiarVersionSi'), async () => {
            try {
                await Instancias.validarLoader(v)
            } catch(err) {
                error.textContent = err.displayable ?? err.message
                error.hidden = false
                return
            }
            guardar()
        })
    } else {
        guardar()
    }
})
document.getElementById('editNombre').addEventListener('input', () => {
    document.getElementById('editGuardado').hidden = true
})
seccionInstancia.querySelector('[data-accion="iconoElegir"]').addEventListener('click', async () => {
    const res = await remote.dialog.showOpenDialog(remote.getCurrentWindow(), {
        title: tInicio('editIconoElegir'),
        properties: ['openFile'],
        filters: [{ name: tInicio('imagenes'), extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }]
    })
    if(!res.canceled && res.filePaths.length > 0){
        await Instancias.ponerIcono(instanciaAbierta, res.filePaths[0])
        pintarCabezaInstancia(Instancias.obtener(instanciaAbierta))
        pintarInstancias()
    }
})
seccionInstancia.querySelector('[data-accion="iconoQuitar"]').addEventListener('click', async () => {
    await Instancias.ponerIcono(instanciaAbierta, null)
    pintarCabezaInstancia(Instancias.obtener(instanciaAbierta))
    pintarInstancias()
})

// Mods editables: los de una instancia propia y los "extra" que el jugador agrega a un servidor.

/**
 * Lista de .jar de una carpeta mods que se pueden activar, desactivar, borrar y
 * agregar (botón o arrastrando). Con `excluir`, se ocultan los archivos que maneja
 * la distribution (en los servidores).
 *
 * @param {{zona: HTMLElement, lista: HTMLElement, resumen: HTMLElement, soltar: HTMLElement,
 *   botonCarpeta: HTMLElement, botonAgregar: HTMLElement, carpeta: () => string,
 *   excluir?: () => Set<string>, textoVacio: string}} o
 */
function listaModsEditable(o){
    let carga = 0

    async function cargar(){
        const n = ++carga
        o.resumen.textContent = tInicio('cargando')
        const excluir = o.excluir ? o.excluir() : new Set()
        const mods = (await ModsJar.listar(o.carpeta()))
            .filter(m => !excluir.has(pathInicio.normalize(m.ruta).replace(/\.disabled$/i, '').toLowerCase()))
        if(n !== carga){
            return
        }
        o.lista.replaceChildren()
        const activos = mods.filter(m => m.activo).length
        o.resumen.textContent = mods.length > 0 ? tInicio('modsResumen', { activos, total: mods.length }) : ''
        if(mods.length === 0){
            o.lista.append(vacio(o.textoVacio))
            return
        }
        const filas = new Map()
        for(const m of mods){
            const fila = filaModEditable(m)
            filas.set(m.archivo, fila)
            o.lista.append(fila)
        }
        if(o.contexto){
            anotarActualizaciones(n, filas)
        }
    }

    /**
     * Marca los mods que vienen de Modrinth y tienen una versión nueva.
     */
    async function anotarActualizaciones(n, filas){
        let instalados
        try {
            instalados = await Modrinth.instalados(o.carpeta(), { tipo: 'mod', ...o.contexto() })
        } catch(err) {
            loggerInicio.debug('Sin datos de Modrinth para los mods instalados.', err.message)
            return
        }
        if(n !== carga){
            return
        }
        for(const inst of instalados.values()){
            const fila = filas.get(inst.archivo)
            if(fila == null || inst.nueva == null){
                continue
            }
            const boton = el('button', 'botonActualizarMod', tInicio('modActualizar', { version: inst.nueva.version_number }))
            boton.addEventListener('click', async () => {
                boton.disabled = true
                try {
                    await Modrinth.actualizar(inst, aLaPapelera)
                } catch(err) {
                    loggerInicio.error('No se pudo actualizar el mod.', err)
                    mostrarError(tInicio('modErrorTitulo'), tInicio('modErrorTexto'))
                }
                cargar()
            })
            fila.querySelector('.modTextos').after(boton)
        }
    }

    function filaModEditable(m){
        const fila = el('div', 'filaMod')
        fila.toggleAttribute('apagado', !m.activo)
        const interruptor = el('label', 'interruptor')
        interruptor.title = m.activo ? tInicio('modDesactivar') : tInicio('modActivar')
        const chk = el('input')
        chk.type = 'checkbox'
        chk.checked = m.activo
        chk.setAttribute('aria-label', `${m.nombre}: ${interruptor.title}`)
        chk.addEventListener('change', async () => {
            try {
                await ModsJar.alternar(m.ruta, chk.checked)
            } catch(err) {
                loggerInicio.error('No se pudo cambiar el mod.', err)
                mostrarError(tInicio('modErrorTitulo'), tInicio('modErrorTexto'))
            }
            cargar()
        })
        interruptor.append(chk, el('span', 'interruptorRiel'))
        const textos = el('div', 'modTextos')
        textos.append(el('span', 'modNombre', m.nombre))
        textos.append(el('span', 'modVersion', [m.version, m.archivo].filter(Boolean).join(' · ')))
        const borrar = el('button', 'botonIcono')
        borrar.innerHTML = ICONO_PAPELERA
        borrar.title = tInicio('modBorrar')
        borrar.setAttribute('aria-label', `${tInicio('modBorrar')}: ${m.nombre}`)
        borrar.addEventListener('click', () => {
            confirmar(tInicio('modBorrarTitulo', { nombre: m.nombre }), tInicio('modBorrarTexto'), tInicio('borrarSi'), async () => {
                if(!await aLaPapelera(m.ruta)){
                    mostrarError(tInicio('modErrorTitulo'), tInicio('modErrorTexto'))
                }
                cargar()
            })
        })
        fila.append(interruptor, textos, borrar)
        return fila
    }

    async function agregar(rutas){
        const jars = rutas.filter(r => /\.jar$/i.test(r))
        if(jars.length === 0){
            return
        }
        try {
            await ModsJar.agregar(o.carpeta(), jars)
        } catch(err) {
            loggerInicio.error('No se pudieron agregar los mods.', err)
            mostrarError(tInicio('modErrorTitulo'), tInicio('modErrorTexto'))
        }
        cargar()
    }

    o.botonCarpeta.addEventListener('click', () => abrirCarpeta(o.carpeta()))
    o.botonAgregar.addEventListener('click', async () => {
        const res = await remote.dialog.showOpenDialog(remote.getCurrentWindow(), {
            title: tInicio('modsAgregar'),
            properties: ['openFile', 'multiSelections'],
            filters: [{ name: 'Mods', extensions: ['jar'] }]
        })
        if(!res.canceled){
            agregar(res.filePaths)
        }
    })

    let arrastres = 0
    o.zona.addEventListener('dragenter', e => {
        e.preventDefault()
        arrastres++
        o.soltar.setAttribute('activa', '')
    })
    o.zona.addEventListener('dragleave', () => {
        if(--arrastres <= 0){
            arrastres = 0
            o.soltar.removeAttribute('activa')
        }
    })
    o.zona.addEventListener('drop', e => {
        e.preventDefault()
        arrastres = 0
        o.soltar.removeAttribute('activa')
        const { webUtils } = require('electron')
        agregar([...e.dataTransfer.files].map(f => webUtils.getPathForFile(f)).filter(Boolean))
    })

    return { cargar, agregar }
}

const modsInstancia = listaModsEditable({
    zona: seccionInstancia.querySelector('.pestana[data-pestana="mods"]'),
    lista: document.getElementById('instanciaMods'),
    resumen: document.getElementById('modsResumen'),
    soltar: document.getElementById('zonaSoltar'),
    botonCarpeta: seccionInstancia.querySelector('[data-accion="modsCarpeta"]'),
    botonAgregar: seccionInstancia.querySelector('[data-accion="modsAgregar"]'),
    carpeta: () => pathInicio.join(Instancias.carpeta(instanciaAbierta), 'mods'),
    contexto: () => {
        const inst = Instancias.obtener(instanciaAbierta)
        return { mc: inst.mc, loader: inst.loader }
    },
    textoVacio: tInicio('modsVacio')
})
const cargarModsInstancia = () => modsInstancia.cargar()
const agregarMods = rutas => modsInstancia.agregar(rutas)

/**
 * Archivos que trae la distribution del servidor (recursivo, en minúsculas): los
 * mods extra del jugador son los .jar de su carpeta mods que no están acá.
 */
function archivosDeLaDistribution(serv){
    const rutas = new Set()
    const recorrer = mods => {
        for(const m of mods){
            try {
                rutas.add(pathInicio.normalize(m.getPath()).toLowerCase())
            } catch(_err) {
                // Módulo sin ruta (no pasa con mods): se ignora.
            }
            recorrer(m.subModules)
        }
    }
    recorrer(serv.modules)
    return rutas
}

const seccionServidorMods = document.querySelector('.pestana[data-grupo="servidor"][data-pestana="mods"]')
const modsExtraServidor = listaModsEditable({
    zona: document.getElementById('bloqueModsExtra'),
    lista: document.getElementById('servidorModsExtra'),
    resumen: document.getElementById('extraResumen'),
    soltar: document.getElementById('extraSoltar'),
    botonCarpeta: seccionServidorMods.querySelector('[data-accion="extraCarpeta"]'),
    botonAgregar: seccionServidorMods.querySelector('[data-accion="extraAgregar"]'),
    carpeta: () => pathInicio.join(ConfigManager.getInstanceDirectory(), idVista(), 'mods'),
    excluir: () => {
        const serv = distroInicio?.getServerById(idVista())
        return serv ? archivosDeLaDistribution(serv) : new Set()
    },
    contexto: () => {
        const serv = servidorPorId(idVista())
        return { mc: serv?.rawServer.minecraftVersion, loader: serv ? loaderDeServidor(serv) : 'vanilla' }
    },
    textoVacio: tInicio('modsExtraVacio')
})

// Rendimiento (instancias y servidores): ver montarRendimiento.
montarRendimiento('instancia', () => instanciaAbierta)
montarRendimiento('servidor', () => servidorVista)

// Duplicar y borrar
seccionInstancia.querySelector('[data-accion="duplicar"]').addEventListener('click', async e => {
    const boton = e.currentTarget
    const inst = Instancias.obtener(instanciaAbierta)
    boton.disabled = true
    boton.textContent = tInicio('duplicando')
    try {
        const copia = await Instancias.duplicar(inst.id, tInicio('copiaDe', { nombre: inst.nombre }).substring(0, 40))
        pintarInstancias()
        abrirInstancia(copia.id)
    } catch(err) {
        loggerInicio.error('No se pudo duplicar la instancia.', err)
        mostrarError(tInicio('duplicarErrorTitulo'), tInicio('duplicarErrorTexto'))
    } finally {
        boton.disabled = false
        boton.textContent = tInicio('instDuplicar')
    }
})
seccionInstancia.querySelector('[data-accion="borrar"]').addEventListener('click', () => {
    const inst = Instancias.obtener(instanciaAbierta)
    confirmar(tInicio('borrarTitulo', { nombre: inst.nombre }), tInicio('borrarTexto'), tInicio('borrarSi'), async () => {
        const carpeta = Instancias.carpeta(inst.id)
        if(await fsInicio.pathExists(carpeta) && !await aLaPapelera(carpeta)){
            mostrarError(tInicio('borrarErrorTitulo'), tInicio('borrarErrorTexto'))
            return
        }
        Instancias.quitar(inst.id)
        if(ConfigManager.getUltimaSeleccion()?.id === inst.id){
            ConfigManager.setUltimaSeleccion(null)
            ConfigManager.save()
        }
        pintarInstancias()
        pintarContinuar()
        irA('instancias')
    })
})

/* ---------- Crear instancia ---------- */

const modalCrear = document.getElementById('modalCrear')
const formCrear = document.getElementById('formCrear')
const crearError = document.getElementById('crearError')
const creador = selectorVersiones({
    loaders: document.getElementById('crearLoaders'),
    version: document.getElementById('crearVersion'),
    loaderVersion: document.getElementById('crearLoaderVersion'),
    campoLoaderVersion: document.getElementById('crearLoaderVersionCampo'),
    snapshots: document.getElementById('crearSnapshots'),
    error: crearError
})

/**
 * Pasos de Crear instancia: 'elegir' (cómo empezar), 'nueva' (desde cero) e
 * 'importar' (usar un modpack).
 */
function pasoCrear(paso){
    elegirPestana('crear', paso)
    formCrear.setAttribute('paso', paso)
    document.getElementById('crearTitulo').hidden = paso === 'importar'
    document.getElementById('crearAcciones').hidden = paso === 'importar'
    document.getElementById('crearConfirmar').hidden = paso !== 'nueva'
    formCrear.querySelector('.crearVolver').hidden = paso !== 'nueva'
    crearError.hidden = true
    if(paso === 'nueva'){
        document.getElementById('crearNombre').focus()
    } else if(paso === 'importar'){
        if(typeof abrirModpacks === 'function'){
            abrirModpacks()
        }
    } else {
        formCrear.querySelector('[data-accion="desdeCero"]').focus()
    }
}

function abrirCrear(paso = 'elegir'){
    formCrear.reset()
    creador.reiniciar('vanilla')
    modalCrear.hidden = false
    pasoCrear(paso)
}

formCrear.querySelector('[data-accion="desdeCero"]').addEventListener('click', () => pasoCrear('nueva'))
formCrear.querySelector('[data-accion="usarModpack"]').addEventListener('click', () => pasoCrear('importar'))
for(const b of formCrear.querySelectorAll('[data-accion="volverCrear"]')){
    b.addEventListener('click', () => pasoCrear('elegir'))
}

function cerrarCrear(){
    modalCrear.hidden = true
}

formCrear.querySelector('[data-accion="cancelar"]').addEventListener('click', cerrarCrear)
modalCrear.addEventListener('mousedown', e => {
    if(e.target === modalCrear){
        cerrarCrear()
    }
})
modalCrear.addEventListener('keydown', e => {
    if(e.key === 'Escape'){
        cerrarCrear()
    }
})
formCrear.addEventListener('submit', async e => {
    e.preventDefault()
    // Enter en el buscador de modpacks no crea nada.
    if(formCrear.getAttribute('paso') !== 'nueva'){
        return
    }
    const nombre = document.getElementById('crearNombre').value.trim()
    const v = creador.valor()
    if(!nombre || !v.completo){
        crearError.textContent = tInicio('errorIncompleto')
        crearError.hidden = false
        return
    }
    const boton = document.getElementById('crearConfirmar')
    try {
        // Forge y NeoForge: que exista el instalador antes de crear nada.
        boton.disabled = true
        boton.textContent = tInicio('revisando')
        await Instancias.validarLoader(v)
        const inst = Instancias.crear({ nombre, mc: v.mc, loader: v.loader, loaderVersion: v.loaderVersion })
        cerrarCrear()
        pintarInstancias()
        abrirInstancia(inst.id)
    } catch(err) {
        loggerInicio.error('No se pudo crear la instancia.', err)
        crearError.textContent = err.displayable ?? err.message
        crearError.hidden = false
    } finally {
        boton.disabled = false
        boton.textContent = tInicio('crear')
    }
})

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
    const etiqueta = tInicioEjsRefrescar ?? (tInicioEjsRefrescar = botones[0]?.querySelector('.textoActualizarServidores').textContent ?? '')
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
                ponerTexto(etiqueta)
            }
        }, 3000)
    }
}
let tInicioEjsRefrescar = null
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

/* ---------- Rendimiento: RAM, Java y argumentos (instancias y servidores) ---------- */

function raizRendimiento(grupo){
    return document.querySelector(`[data-rendimiento="${grupo}"]`)
}

/**
 * Java elegido en palabras: "Java 21 (incluido)" o "Java 21 · Corretto". La ruta
 * completa queda en el texto al pasar el mouse.
 */
function textoJava(ruta){
    if(!ruta){
        return tInicio('instJavaNinguno')
    }
    const version = ruta.match(/(?:jdk|jre|java|temurin|corretto|zulu)[-_ ]?(?:1\.)?(\d{1,2})(?=[^\d]|$)/i)?.[1]
        ?? ruta.match(/[\\/](\d{1,2})(?:\.\d+)+[^\\/]*[\\/]bin/i)?.[1]
    const incluido = pathInicio.resolve(ruta).toLowerCase().startsWith(pathInicio.resolve(ConfigManager.getDataDirectory()).toLowerCase())
    const marca = /corretto/i.test(ruta) ? 'Amazon Corretto' : /temurin|adoptium/i.test(ruta) ? 'Eclipse Temurin' : /zulu/i.test(ruta) ? 'Zulu' : /graalvm/i.test(ruta) ? 'GraalVM' : null
    const nombre = version ? `Java ${version}` : 'Java'
    if(incluido){
        return tInicio('javaIncluido', { java: nombre })
    }
    return marca ? `${nombre} · ${marca}` : `${nombre} · ${pathInicio.basename(pathInicio.dirname(pathInicio.dirname(ruta)))}`
}

/** RAM recomendada por el admin para un servidor (en GB), si la puso. */
function ramRecomendadaServidor(id){
    const mb = distroInicio?.getServerById(id)?.rawServer.javaOptions?.ram?.recommended
    return mb ? Math.round(mb / 1024 * 2) / 2 : null
}

function pintarRendimiento(grupo, id){
    const raiz = raizRendimiento(grupo)
    if(raiz == null || id == null){
        return
    }
    const q = rol => raiz.querySelector(`[data-rol="${rol}"]`)
    const total = require('os').totalmem() / GB
    const rango = q('ram')
    rango.max = Math.max(2, Math.floor(total - 1))
    rango.value = ramAGb(ConfigManager.getMaxRAM(id))
    q('ramValor').textContent = `${rango.value} GB`
    q('ramTotal').textContent = tInicio('instMemoriaTotal', { total: total.toFixed(1) })
    const recomendada = grupo === 'servidor' ? ramRecomendadaServidor(id) : null
    q('ramRecomendada').hidden = recomendada == null
    if(recomendada != null){
        q('ramRecomendada').textContent = tInicio('ramRecomendada', { gb: recomendada })
    }
    const java = ConfigManager.getJavaExecutable(id)
    q('java').textContent = textoJava(java)
    q('java').title = java ?? ''
    q('jvm').value = ConfigManager.getJVMOptions(id).join(' ')
    q('jvmGuardado').hidden = true
}

/**
 * Conecta los controles de una pestaña Rendimiento. Todo se guarda con el id
 * que devuelve idActual (la instancia o el servidor abierto).
 */
function montarRendimiento(grupo, idActual){
    const raiz = raizRendimiento(grupo)
    if(raiz == null){
        return
    }
    const q = rol => raiz.querySelector(`[data-rol="${rol}"]`)
    q('ram').addEventListener('input', e => {
        q('ramValor').textContent = `${e.target.value} GB`
    })
    q('ram').addEventListener('change', e => {
        const valor = gbATexto(parseFloat(e.target.value))
        ConfigManager.setMaxRAM(idActual(), valor)
        ConfigManager.setMinRAM(idActual(), valor)
        ConfigManager.save()
    })
    raiz.querySelector('[data-accion="java"]').addEventListener('click', async () => {
        const res = await remote.dialog.showOpenDialog(remote.getCurrentWindow(), {
            title: tInicio('instElegirJava'),
            properties: ['openFile'],
            filters: process.platform === 'win32' ? [{ name: 'Java', extensions: ['exe'] }] : []
        })
        if(!res.canceled && res.filePaths.length > 0){
            ConfigManager.setJavaExecutable(idActual(), res.filePaths[0])
            ConfigManager.save()
            pintarRendimiento(grupo, idActual())
        }
    })
    raiz.querySelector('[data-accion="javaAuto"]').addEventListener('click', () => {
        // Sin Java elegido, al jugar se busca o se baja el que pida esa versión.
        ConfigManager.setJavaExecutable(idActual(), null)
        ConfigManager.save()
        pintarRendimiento(grupo, idActual())
    })
    raiz.querySelector('[data-accion="jvmGuardar"]').addEventListener('click', () => {
        const args = q('jvm').value.split(/\s+/).filter(Boolean)
        ConfigManager.setJVMOptions(idActual(), args)
        ConfigManager.save()
        q('jvmGuardado').hidden = false
    })
    raiz.querySelector('[data-accion="jvmDefecto"]').addEventListener('click', () => {
        ConfigManager.setJVMOptions(idActual(), [...JVM_DEFECTO])
        ConfigManager.save()
        q('jvm').value = JVM_DEFECTO.join(' ')
        q('jvmGuardado').hidden = false
    })
    q('jvm').addEventListener('input', () => {
        q('jvmGuardado').hidden = true
    })
}

/* ---------- Cambiar de cuenta desde la barra lateral ---------- */

const menuCuentas = document.getElementById('menuCuentas')
const botonCuentas = document.getElementById('cuentaCambiar')

function cerrarMenuCuentas(){
    menuCuentas.hidden = true
    botonCuentas.setAttribute('aria-expanded', 'false')
}

function abrirMenuCuentas(){
    const actual = ConfigManager.getSelectedAccount()?.uuid
    const cuentas = Object.values(ConfigManager.getAuthAccounts())
    menuCuentas.replaceChildren()
    for(const c of cuentas){
        const item = el('button', 'itemMenu')
        item.type = 'button'
        item.setAttribute('role', 'menuitemradio')
        item.setAttribute('aria-checked', String(c.uuid === actual))
        const cara = el('img')
        cara.alt = ''
        cara.src = `https://mc-heads.net/avatar/${c.uuid}/32`
        item.append(cara, el('span', null, c.displayName))
        if(c.uuid === actual){
            item.append(el('span', 'itemMenuMarca', '✓'))
        }
        item.addEventListener('click', () => {
            cerrarMenuCuentas()
            if(c.uuid !== actual){
                setSelectedAccount(c.uuid)
            }
        })
        menuCuentas.append(item)
    }
    menuCuentas.append(el('div', 'separadorMenu'))
    const agregar = el('button', 'itemMenu', tInicio('agregarCuenta'))
    agregar.type = 'button'
    agregar.setAttribute('role', 'menuitem')
    agregar.addEventListener('click', async () => {
        cerrarMenuCuentas()
        await abrirAjustesEn('settingsTabAccount')
        document.getElementById('settingsAddMicrosoftAccount').click()
    })
    const administrar = el('button', 'itemMenu', tInicio('administrarCuentas'))
    administrar.type = 'button'
    administrar.setAttribute('role', 'menuitem')
    administrar.addEventListener('click', () => {
        cerrarMenuCuentas()
        abrirAjustesEn('settingsTabAccount')
    })
    menuCuentas.append(agregar, administrar)
    menuCuentas.hidden = false
    botonCuentas.setAttribute('aria-expanded', 'true')
    menuCuentas.querySelector('.itemMenu')?.focus()
}

botonCuentas.addEventListener('click', e => {
    e.stopPropagation()
    if(menuCuentas.hidden){
        abrirMenuCuentas()
    } else {
        cerrarMenuCuentas()
    }
})
document.addEventListener('click', e => {
    if(!menuCuentas.hidden && !menuCuentas.contains(e.target)){
        cerrarMenuCuentas()
    }
})
menuCuentas.addEventListener('keydown', e => {
    const items = [...menuCuentas.querySelectorAll('.itemMenu')]
    const i = items.indexOf(document.activeElement)
    if(e.key === 'Escape'){
        cerrarMenuCuentas()
        botonCuentas.focus()
    } else if(e.key === 'ArrowDown'){
        e.preventDefault()
        items[(i + 1) % items.length]?.focus()
    } else if(e.key === 'ArrowUp'){
        e.preventDefault()
        items[(i - 1 + items.length) % items.length]?.focus()
    }
})

/* ---------- Mundos y capturas (pestaña Carpetas) ---------- */

/** Respaldos fuera de la instancia: si se borra la instancia, los respaldos quedan. */
function carpetaRespaldos(id){
    return pathInicio.join(ConfigManager.getDataDirectory(), 'respaldos', id)
}

function tamanoLegible(bytes){
    if(bytes >= 1024 ** 3){
        return (bytes / 1024 ** 3).toFixed(1) + ' GB'
    }
    if(bytes >= 1024 ** 2){
        return Math.round(bytes / 1024 ** 2) + ' MB'
    }
    return Math.max(1, Math.round(bytes / 1024)) + ' KB'
}

/** "Mi mundo 2026-12-25 18-30.zip", o con (2), (3)... si ya existe: nunca se pisa uno. */
async function nombreRespaldoLibre(carpeta, mundo){
    const d = new Date()
    const dos = n => String(n).padStart(2, '0')
    const base = `${mundo} ${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())} ${dos(d.getHours())}-${dos(d.getMinutes())}`
    let nombre = base + '.zip'
    for(let i = 2; await fsInicio.pathExists(pathInicio.join(carpeta, nombre)); i++){
        nombre = `${base} (${i}).zip`
    }
    return pathInicio.join(carpeta, nombre)
}

function comprimirMundo(origen, destino){
    return new Promise((resolve, reject) => {
        const hijo = require('child_process').fork(pathInicio.join(__dirname, 'assets', 'js', 'respaldoworker.js'), [], { stdio: 'pipe' })
        let listo = false
        hijo.on('message', m => {
            listo = true
            hijo.disconnect()
            if(m.tipo === 'listo'){
                resolve(m.bytes)
            } else {
                reject(new Error(m.mensaje))
            }
        })
        hijo.on('exit', code => {
            if(!listo){
                reject(new Error(`El respaldo terminó con código ${code}.`))
            }
        })
        hijo.send({ origen, destino })
    })
}

async function respaldarMundo(boton, carpetaJuego, id, mundo, estado){
    // Con el juego abierto el mundo cambia mientras se copia: se avisa, no se bloquea.
    if(juegoAbiertoEnCarpeta(carpetaJuego)){
        const seguir = await preguntarAntesDeJugar(tInicio('mundos.abiertoTitulo'), tInicio('mundos.abiertoTexto'), tInicio('mundos.respaldarIgual'))
        if(!seguir){
            return
        }
    }
    boton.disabled = true
    estado.textContent = tInicio('mundos.respaldando')
    estado.className = 'mundoEstado'
    try {
        const destino = await nombreRespaldoLibre(carpetaRespaldos(id), mundo)
        const bytes = await comprimirMundo(pathInicio.join(carpetaJuego, 'saves', mundo), destino)
        estado.textContent = tInicio('mundos.respaldado', { tam: tamanoLegible(bytes) })
        estado.classList.add('ok')
    } catch(err) {
        loggerInicio.error('No se pudo respaldar el mundo.', err)
        estado.textContent = tInicio('mundos.errorRespaldo')
        estado.classList.add('error')
    } finally {
        boton.disabled = false
    }
}

/** Lee los mundos (carpetas de saves con level.dat), los más jugados recién primero. */
async function leerMundos(carpetaJuego){
    const saves = pathInicio.join(carpetaJuego, 'saves')
    let nombres = []
    try {
        nombres = await fsInicio.readdir(saves)
    } catch(_err) {
        return []
    }
    const mundos = []
    for(const n of nombres){
        try {
            const st = await fsInicio.stat(pathInicio.join(saves, n, 'level.dat'))
            mundos.push({ nombre: n, cambio: st.mtimeMs })
        } catch(_err) {
            // No es un mundo.
        }
    }
    return mundos.sort((a, b) => b.cambio - a.cambio)
}

async function leerCapturas(carpetaJuego, max){
    const carpeta = pathInicio.join(carpetaJuego, 'screenshots')
    try {
        const archivos = (await fsInicio.readdir(carpeta)).filter(f => /\.png$/i.test(f))
        const conFecha = await Promise.all(archivos.map(async f => ({ ruta: pathInicio.join(carpeta, f), t: (await fsInicio.stat(pathInicio.join(carpeta, f))).mtimeMs })))
        return { total: archivos.length, ultimas: conFecha.sort((a, b) => b.t - a.t).slice(0, max) }
    } catch(_err) {
        return { total: 0, ultimas: [] }
    }
}

let pedidoMundos = 0
async function pintarMundos(contenedor, carpetaJuego, id){
    const pedido = ++pedidoMundos
    const [mundos, capturas] = await Promise.all([leerMundos(carpetaJuego), leerCapturas(carpetaJuego, 8)])
    if(pedido !== pedidoMundos){
        return
    }
    contenedor.replaceChildren()

    const bloque = el('section', 'panel bloqueMundos')
    const cabeza = el('div', 'bloqueMundosCabeza')
    cabeza.append(el('h3', 'tituloPixel', tInicio('mundos.titulo')))
    const verRespaldos = el('button', 'botonSecundario', tInicio('mundos.verRespaldos'))
    verRespaldos.type = 'button'
    verRespaldos.addEventListener('click', async () => {
        await fsInicio.ensureDir(carpetaRespaldos(id))
        shell.openPath(carpetaRespaldos(id))
    })
    cabeza.append(verRespaldos)
    bloque.append(cabeza, el('p', 'textoSuave', tInicio('mundos.nota')))
    if(mundos.length === 0){
        bloque.append(el('p', 'textoSuave', tInicio('mundos.sinMundos')))
    }
    for(const m of mundos){
        const fila = el('div', 'filaMundo')
        const textos = el('div', 'mundoTextos')
        textos.append(el('span', 'mundoNombre', m.nombre), el('span', 'textoSuave', tInicio('mundos.jugado', { fecha: new Date(m.cambio).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) })))
        const estado = el('span', 'mundoEstado')
        const abrir = el('button', 'botonSecundario', tInicio('mundos.abrir'))
        abrir.type = 'button'
        abrir.addEventListener('click', () => shell.openPath(pathInicio.join(carpetaJuego, 'saves', m.nombre)))
        const respaldar = el('button', 'botonPrincipal', tInicio('mundos.respaldar'))
        respaldar.type = 'button'
        respaldar.addEventListener('click', () => respaldarMundo(respaldar, carpetaJuego, id, m.nombre, estado))
        fila.append(textos, estado, abrir, respaldar)
        bloque.append(fila)
    }
    contenedor.append(bloque)

    if(capturas.total > 0){
        const bloqueCap = el('section', 'panel bloqueMundos')
        const cabezaCap = el('div', 'bloqueMundosCabeza')
        cabezaCap.append(el('h3', 'tituloPixel', tInicio('mundos.capturas', { n: capturas.total })))
        const verTodas = el('button', 'botonSecundario', tInicio('mundos.verCapturas'))
        verTodas.type = 'button'
        verTodas.addEventListener('click', () => shell.openPath(pathInicio.join(carpetaJuego, 'screenshots')))
        cabezaCap.append(verTodas)
        const grilla = el('div', 'grillaCapturas')
        for(const c of capturas.ultimas){
            const b = el('button', 'captura')
            b.type = 'button'
            b.title = pathInicio.basename(c.ruta)
            const img = el('img')
            img.alt = pathInicio.basename(c.ruta)
            img.loading = 'lazy'
            img.src = require('url').pathToFileURL(c.ruta).href
            b.append(img)
            b.addEventListener('click', () => shell.openPath(c.ruta))
            grilla.append(b)
        }
        bloqueCap.append(cabezaCap, grilla)
        contenedor.append(bloqueCap)
    }
}

/* ---------- Verificar archivos (pestaña Carpetas) ---------- */

document.querySelector('.pestana[data-grupo="servidor"][data-pestana="carpetas"] [data-accion="verificar"]')
    .addEventListener('click', () => verificarArchivos('servidor', idVista()))
document.querySelector('.pestana[data-grupo="instancia"][data-pestana="carpetas"] [data-accion="verificar"]')
    .addEventListener('click', () => verificarArchivos('instancia', instanciaAbierta))
