/**
 * Mis servidores (sección Servidores): los servidores propios de cada jugador,
 * leídos de la lista Multijugador de sus instancias o agregados a mano.
 * JUGAR abre la instancia y entra directo a ese servidor.
 *
 * Todo lo que viene del servidor o de servers.dat (nombre, MOTD, icono) se pone
 * como texto o como PNG en base64 validado: nunca como HTML.
 */
const MisServidores = require('./assets/js/misservidores')
const { resolverDireccion } = require('./assets/js/serverstatus')

const tMios = (clave, datos) => Lang.queryJS('inicio.misServidoresUi.' + clave, datos)
const listaMios = document.getElementById('listaMisServidores')
const menuMio = crearMenuFlotante(document.getElementById('menuMiServidor'))
const modalMio = document.getElementById('modalMiServidor')
const formMio = document.getElementById('formMiServidor')

/** Estado por dirección: { online, onlinePlayers, maxPlayers, motd, icono } o null mientras carga. */
const estadosMios = new Map()
let misServidores = []
let pedidoMios = 0

/** Instancias propias, la jugada más recientemente primero (con esa se entra). */
function instanciasParaMios(){
    return Instancias.listar()
        .sort((a, b) => (b.ultimaVez ?? b.creada ?? '').localeCompare(a.ultimaVez ?? a.creada ?? ''))
        .map(i => ({ id: i.id, nombre: i.nombre, carpeta: Instancias.carpeta(i.id) }))
}

/** Los servidores de Potatox no se repiten en Mis servidores. */
function direccionesPotatox(){
    return new Set((distroInicio?.servers ?? []).map(s => MisServidores.clave(s.rawServer.address ?? '')).filter(Boolean))
}

/**
 * @param {{ping?: boolean}} [opciones] ping: false solo lee la lista (Inicio hace
 *  ping solo a los que muestra).
 */
async function refrescarMisServidores({ ping = true } = {}){
    const pedido = ++pedidoMios
    const lista = await MisServidores.listar(instanciasParaMios(), direccionesPotatox())
    if(pedido !== pedidoMios){
        return
    }
    misServidores = lista
    pintarMisServidores()
    repintarInicioPronto()
    if(ping){
        for(const s of lista){
            pingMio(s)
        }
    }
}

/** Inicio también muestra Mis servidores (iniciomios.js): se repinta una vez por tanda. */
let repintadoInicio = null
function repintarInicioPronto(){
    if(repintadoInicio == null){
        repintadoInicio = setTimeout(() => {
            repintadoInicio = null
            if(typeof pintarMiosInicio === 'function'){
                pintarMiosInicio()
            }
        }, 50)
    }
}

async function pingMio(s){
    try {
        const { host, port } = await resolverDireccion(s.direccion)
        estadosMios.set(s.clave, await pingServidor({ hostname: host, port }))
    } catch(_err) {
        estadosMios.set(s.clave, { online: false })
    }
    const fila = listaMios.querySelector(`[data-clave="${CSS.escape(s.clave)}"]`)
    if(fila){
        fila.replaceWith(filaMio(s))
    }
    repintarInicioPronto()
}

function pintarMisServidores(){
    listaMios.replaceChildren()
    if(Instancias.listar().length === 0){
        listaMios.append(vacio(tMios('sinInstancias')))
        return
    }
    if(misServidores.length === 0){
        listaMios.append(vacio(tMios('vacio')))
        return
    }
    for(const s of misServidores){
        listaMios.append(filaMio(s))
    }
}

function iconoMio(s, estado){
    const img = el('img', 'miServidorIcono')
    img.alt = ''
    // Primero el que manda el servidor (actual), después el que guardó el juego.
    img.src = estado?.icono ?? s.icono ?? 'assets/images/potato/icono-64.png'
    img.onerror = () => {
        img.onerror = null
        img.src = 'assets/images/potato/icono-64.png'
    }
    return img
}

function chipMio(estado){
    if(estado == null){
        return chipDeEstado('cargando', tInicio('estado.cargando'))
    }
    if(estado.online){
        return chipDeEstado('enLinea', tInicio('estado.enLinea', { jugadores: estado.onlinePlayers ?? 0, max: estado.maxPlayers ?? 0 }))
    }
    return chipDeEstado('apagado', tMios('noResponde'))
}

function filaMio(s){
    const estado = estadosMios.get(s.clave)
    const fila = el('div', 'filaMiServidor')
    fila.dataset.clave = s.clave
    fila.tabIndex = 0

    const textos = el('div', 'miServidorTextos')
    const linea1 = el('div', 'miServidorLinea')
    linea1.append(el('span', 'miServidorNombre', s.nombre), chipMio(estado))
    const motd = estado?.motd ? String(estado.motd).replace(/\s+/g, ' ').trim().slice(0, 140) : ''
    const detalle = el('span', 'textoSuave miServidorDetalle', s.direccion)
    textos.append(linea1, detalle)
    if(motd){
        textos.append(el('span', 'miServidorMotd', motd))
    }

    const inst = s.instancias[0]
    const lugar = el('span', 'miServidorInstancia')
    if(inst){
        lugar.textContent = s.instancias.length > 1
            ? tMios('enInstancias', { nombre: inst.nombre, n: s.instancias.length - 1 })
            : tMios('enInstancia', { nombre: inst.nombre })
        lugar.title = s.instancias.map(i => i.nombre).join(', ')
    } else {
        lugar.textContent = tMios('sinInstancia')
    }

    const jugar = el('button', 'botonPrincipal', tMios('jugar'))
    jugar.type = 'button'
    jugar.disabled = inst == null
    jugar.addEventListener('click', e => {
        e.stopPropagation()
        jugarMio(s, inst?.id)
    })
    const mas = el('button', 'botonIcono')
    mas.type = 'button'
    mas.setAttribute('aria-label', tMios('opciones'))
    mas.setAttribute('aria-haspopup', 'menu')
    mas.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></svg>'
    mas.addEventListener('click', e => {
        e.stopPropagation()
        const r = mas.getBoundingClientRect()
        abrirMenuMio(s, r.left - 120, r.bottom + 4, mas)
    })

    fila.append(iconoMio(s, estado), textos, lugar, jugar, mas)
    fila.addEventListener('contextmenu', e => {
        e.preventDefault()
        abrirMenuMio(s, e.clientX, e.clientY, fila)
    })
    fila.addEventListener('keydown', e => {
        if(e.target !== fila){
            return
        }
        if(e.key === 'Enter' && inst){
            jugarMio(s, inst.id)
        } else if(e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')){
            e.preventDefault()
            const r = fila.getBoundingClientRect()
            abrirMenuMio(s, r.right - 200, r.bottom - 6, fila)
        }
    })
    return fila
}

function jugarMio(s, idInstancia){
    if(idInstancia == null){
        return
    }
    lanzarInstancia(idInstancia, s.direccion)
}

/* ---------- Menú (⋯ y clic derecho) ---------- */

function abrirMenuMio(s, x, y, origen){
    const items = []
    // Jugar con otra instancia donde también está.
    for(const inst of s.instancias){
        items.push(menuMio.item(tMios('jugarCon', { nombre: inst.nombre }), () => jugarMio(s, inst.id)))
    }
    if(s.instancias.length > 0){
        items.push('separador')
    }
    items.push(
        menuMio.item(tMios('copiar'), () => clipboard.writeText(s.direccion)),
        menuMio.item(tMios('editar'), () => abrirModalMio(s)),
        'separador',
        menuMio.item(tMios('quitar'), () => quitarMio(s), { peligro: true })
    )
    menuMio.abrir(items, { x, y, origen })
}

/**
 * Quitar siempre pregunta. Si viene del juego, solo se esconde (sigue en Multijugador).
 * El aviso del launcher muestra HTML: el nombre (de servers.dat, ajeno) va escapado.
 */
async function quitarMio(s){
    const delJuego = s.instancias.length > 0 && !s.manual
    const ok = await preguntarAntesDeJugar(
        tMios('quitarTitulo', { nombre: HtmlSeguro.escapar(s.nombre) }),
        delJuego ? tMios('quitarTextoJuego') : tMios('quitarTexto'),
        tMios('quitarSi'))
    if(!ok){
        return
    }
    MisServidores.quitar(s.clave)
    refrescarMisServidores()
}

/* ---------- Agregar / editar ---------- */

const campoNombreMio = document.getElementById('miServidorNombre')
const campoDireccionMio = document.getElementById('miServidorDireccion')
const campoInstanciaMio = document.getElementById('miServidorInstancia')
const errorMio = document.getElementById('miServidorError')

function abrirModalMio(s = null){
    const instancias = instanciasParaMios()
    campoInstanciaMio.replaceChildren(...instancias.map(i => {
        const o = el('option', null, i.nombre)
        o.value = i.id
        return o
    }))
    campoNombreMio.value = s?.nombre ?? ''
    campoDireccionMio.value = s?.direccion ?? ''
    // La dirección es la identidad: al editar no se cambia (para otra, se agrega otro).
    campoDireccionMio.readOnly = s != null
    if(s?.instancias[0]){
        campoInstanciaMio.value = s.instancias[0].id
    }
    document.getElementById('miServidorTitulo').textContent = s ? tMios('editarTitulo') : tMios('agregarTitulo')
    errorMio.hidden = instancias.length > 0
    errorMio.textContent = instancias.length > 0 ? '' : tMios('sinInstancias')
    formMio.querySelector('[type="submit"]').disabled = instancias.length === 0
    modalMio.hidden = false
    ;(s ? campoNombreMio : campoDireccionMio).focus()
}

function cerrarModalMio(){
    modalMio.hidden = true
}

document.getElementById('agregarMiServidor').addEventListener('click', () => abrirModalMio())
formMio.querySelector('[data-accion="cancelar"]').addEventListener('click', cerrarModalMio)
modalMio.addEventListener('mousedown', e => {
    if(e.target === modalMio){
        cerrarModalMio()
    }
})
formMio.addEventListener('submit', e => {
    e.preventDefault()
    const direccion = campoDireccionMio.value.trim()
    if(!MisServidores.direccionValida(direccion)){
        errorMio.textContent = tMios('direccionInvalida')
        errorMio.hidden = false
        campoDireccionMio.focus()
        return
    }
    MisServidores.agregar({ nombre: campoNombreMio.value, direccion, instancia: campoInstanciaMio.value })
    cerrarModalMio()
    refrescarMisServidores()
})

/* ---------- Cuándo se refresca ---------- */

// Al entrar a Servidores (la lista del juego pudo cambiar mientras se jugaba).
new MutationObserver(() => {
    if(!document.getElementById('seccionServidores').hidden){
        refrescarMisServidores()
    }
}).observe(document.getElementById('seccionServidores'), { attributes: true, attributeFilter: ['hidden'] })

// Estados cada 2 minutos, solo con la sección a la vista.
setInterval(() => {
    if(!document.hidden && seccionActual === 'servidores'){
        for(const s of misServidores){
            pingMio(s)
        }
    }
}, 120000)
