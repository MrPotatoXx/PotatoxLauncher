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

/**
 * Menú flotante (clic derecho, botón ⋯ o cambio de cuenta). Lo ubica dentro de la
 * ventana, lo cierra con clic afuera o al desplazarse, y se maneja con flechas y Esc
 * (Esc devuelve el foco a donde se abrió). Los ítems se arman con item() o 'separador'.
 *
 * @param {HTMLElement} menu El contenedor .menuFlotante.
 * @param {{alCerrar?: Function, cerrarAlDesplazar?: boolean}} o
 */
function crearMenuFlotante(menu, o = {}){
    let origen = null
    const cerrar = () => {
        menu.hidden = true
        o.alCerrar?.()
    }
    const cerrarYVolver = () => {
        cerrar()
        origen?.focus()
    }
    const item = (contenido, fn, op = {}) => {
        const b = el('button', 'itemMenu' + (op.peligro ? ' itemPeligro' : ''), typeof contenido === 'string' ? contenido : null)
        b.type = 'button'
        b.setAttribute('role', op.rol ?? 'menuitem')
        if(op.marcado != null){
            b.setAttribute('aria-checked', String(op.marcado))
        }
        if(typeof contenido !== 'string'){
            b.append(...contenido)
        }
        b.addEventListener('click', () => {
            cerrar()
            fn()
        })
        return b
    }
    /** @param {{x?: number, y?: number, origen?: HTMLElement}} pos Sin x/y, lo ubica el CSS. */
    const abrir = (items, pos = {}) => {
        origen = pos.origen ?? null
        menu.replaceChildren(...items.map(i => i === 'separador' ? el('div', 'separadorMenu') : i))
        menu.hidden = false
        if(pos.x != null){
            menu.style.left = Math.max(8, Math.min(pos.x, window.innerWidth - menu.offsetWidth - 8)) + 'px'
            menu.style.top = Math.min(pos.y, window.innerHeight - menu.offsetHeight - 8) + 'px'
        }
        menu.querySelector('.itemMenu')?.focus()
    }
    document.addEventListener('click', e => {
        if(!menu.hidden && !menu.contains(e.target)){
            cerrar()
        }
    })
    if(o.cerrarAlDesplazar !== false){
        document.addEventListener('scroll', () => {
            if(!menu.hidden){
                cerrar()
            }
        }, true)
    }
    menu.addEventListener('keydown', e => {
        const items = [...menu.querySelectorAll('.itemMenu')]
        const i = items.indexOf(document.activeElement)
        if(e.key === 'Escape'){
            e.stopPropagation()
            cerrarYVolver()
        } else if(e.key === 'ArrowDown'){
            e.preventDefault()
            items[(i + 1) % items.length]?.focus()
        } else if(e.key === 'ArrowUp'){
            e.preventDefault()
            items[(i - 1 + items.length) % items.length]?.focus()
        }
    })
    return { abrir, cerrar, cerrarYVolver, item, get abierto(){ return !menu.hidden } }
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

/** Chip de estado (punto de color + texto). También lo usan Mis servidores. */
function chipDeEstado(clave, texto, ayuda = ''){
    const c = el('span', 'chipEstado')
    c.setAttribute('estado', clave)
    if(ayuda){
        c.title = ayuda
    }
    c.append(el('span', 'punto'), document.createTextNode(texto))
    return c
}

function chipEstado(id){
    const e = estadoServidor(id)
    return chipDeEstado(e.clave, e.texto, ayudaEstado(e.clave))
}

/** Estado de un servidor: protocolo moderno y, si falla, el antiguo. Nunca falla: sin respuesta, online false. */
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

/** Noticia compacta de Inicio: imagen chica, título, fecha y "Leer" (igual alto que las casillas). */
function noticiaInicio(n){
    const tarjeta = el('button', 'noticiaInicio')
    const img = el('img', 'noticiaInicioImagen')
    img.alt = ''
    img.src = n.imagen ? Servidor.imagen(n.imagen) : `${IMG}/noticia-default.jpg`
    img.onerror = () => {
        img.onerror = null
        img.src = `${IMG}/noticia-default.jpg`
    }
    const textos = el('span', 'casillaTextos')
    textos.append(el('span', 'casillaNombre', n.titulo ?? ''), el('span', 'casillaDetalle', n.fecha ? fechaCorta(n.fecha) : (n.etiqueta ?? '')))
    tarjeta.append(img, textos, el('span', 'noticiaLeer', tInicio('noticiaLeerCorto')))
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
    lista.replaceChildren(...recientes.map(noticiaInicio))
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
    document.getElementById('inicioServidores').closest('.bloqueInicio').hidden = servidores.length === 0
    for(const [contenedor, tarjeta] of [[document.getElementById('inicioServidores'), tarjetaServidorInicio], [document.getElementById('listaServidores'), tarjetaServidor]]){
        contenedor.replaceChildren()
        if(servidores.length === 0){
            contenedor.append(vacio(tInicio(Servidor.estado.alcanzable === false ? 'sinServidoresConexion' : 'sinServidores')))
        }
        for(const s of servidores){
            contenedor.append(tarjeta(s))
        }
    }
}

/** Tarjeta de Inicio: paisaje arriba y, debajo, ícono, nombre y "Loader versión · estado". */
function tarjetaServidorInicio(serv){
    const id = serv.rawServer.id
    const t = el('button', 'tarjetaServidor tarjetaServidorInicio')
    t.style.setProperty('--acento', extrasServidores[id]?.colorAcento ?? '#6CC04A')
    if(ConfigManager.getUltimaSeleccion()?.id === id){
        t.setAttribute('ultima', '')
    }
    const arte = el('div', 'tarjetaArte')
    arte.style.backgroundImage = fondoServidor(id)
    const icono = el('img', 'casillaIcono')
    icono.alt = ''
    icono.src = serv.rawServer.icon ? Servidor.imagen(serv.rawServer.icon) : 'assets/images/potato/icono-64.png'
    icono.onerror = () => {
        icono.onerror = null
        icono.src = 'assets/images/potato/icono-64.png'
    }
    const textos = el('span', 'casillaTextos')
    const detalle = el('span', 'casillaDetalle', `${nombreLoader(loaderDeServidor(serv))} ${serv.rawServer.minecraftVersion ?? ''}`.trim() + ' · ')
    detalle.append(chipEstado(id))
    textos.append(el('span', 'casillaNombre', serv.rawServer.name), detalle)
    const cuerpo = el('div', 'casillaInicio')
    cuerpo.append(icono, textos)
    t.append(arte, cuerpo)
    t.addEventListener('click', () => abrirServidor(id))
    return t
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

