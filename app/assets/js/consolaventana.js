/* Ventana de la consola del juego. Sin Node: todo llega por window.consola. */
/* global document, window */
'use strict'

const MAX_LINEAS = 5000

const TEXTOS_BASE = {
    ventana: 'Consola del juego',
    todo: 'Todo',
    avisos: 'Avisos y errores',
    errores: 'Solo errores',
    buscar: 'Buscar en el log…',
    debug: 'Ver debug',
    pausar: 'Pausar',
    seguir: 'Seguir',
    copiar: 'Copiar',
    copiado: 'Copiado.',
    limpiar: 'Limpiar',
    carpeta: 'Carpeta de logs',
    reportar: 'Enviar este error',
    enviando: 'Enviando…',
    enviado: 'Enviado. Código para el admin: {codigo}',
    noEnviado: 'No se pudo enviar. Prueba de nuevo en un rato.',
    muchos: 'Ya enviaste varios reportes. Espera un poco.',
    esperando: 'Esperando al juego…',
    jugando: 'Juego abierto',
    cerrado: 'El juego se cerró',
    caido: 'El juego se cerró con un error (código {codigo})',
    lineas: '{n} líneas',
    lineasFiltro: '{v} de {n} líneas',
    nuevas: '↓ {n} líneas nuevas',
    abajo: '↓ Ir al final',
    vacio: 'Aquí aparecen los mensajes del juego cuando lo abras.'
}

let T = { ...TEXTOS_BASE }
const t = (k, vars) => String(T[k] ?? TEXTOS_BASE[k] ?? k).replace(/\{(\w+)\}/g, (_, v) => vars?.[v] ?? '')

const $ = id => document.getElementById(id)
const caja = $('lineas')
const buscar = $('buscar')
const verDebug = $('verDebug')
const botonPausar = $('pausar')
const irAbajo = $('irAbajo')

/** @type {Array<{t: string, n: string, el: HTMLElement}>} */
let lineas = []
let filtro = 'todo'
let busqueda = ''
let pausado = false
let pegado = true
let nuevas = 0

function pintarTextos(){
    document.title = T.titulo ? `${t('ventana')} · ${T.titulo}` : t('ventana')
    for(const b of document.querySelectorAll('#filtros button')){
        b.textContent = t({ todo: 'todo', aviso: 'avisos', error: 'errores' }[b.dataset.nivel])
    }
    buscar.placeholder = t('buscar')
    $('textoDebug').textContent = t('debug')
    botonPausar.textContent = pausado ? t('seguir') : t('pausar')
    $('copiar').textContent = t('copiar')
    $('limpiar').textContent = t('limpiar')
    $('carpeta').textContent = t('carpeta')
    $('reportar').textContent = t('reportar')
    caja.dataset.vacio = t('vacio')
    contar()
}

function pasaFiltro(l){
    if(l.n === 'debug' && !verDebug.checked){
        return false
    }
    if(filtro === 'error' && l.n !== 'error'){
        return false
    }
    if(filtro === 'aviso' && l.n !== 'error' && l.n !== 'aviso'){
        return false
    }
    return !busqueda || l.t.toLowerCase().includes(busqueda)
}

function contar(){
    const visibles = lineas.reduce((n, l) => n + (l.el.hidden ? 0 : 1), 0)
    $('contador').textContent = visibles === lineas.length
        ? t('lineas', { n: lineas.length })
        : t('lineasFiltro', { v: visibles, n: lineas.length })
    caja.classList.toggle('sinLineas', lineas.length === 0)
}

function alFinal(){
    caja.scrollTop = caja.scrollHeight
    nuevas = 0
    irAbajo.hidden = true
}

function siguiendo(){
    return pegado && !pausado
}

function agregar(lote){
    const frag = document.createDocumentFragment()
    for(const l of lote){
        if(l == null || typeof l.t !== 'string'){
            continue
        }
        const el = document.createElement('div')
        el.className = 'l ' + (['info', 'aviso', 'error', 'debug'].includes(l.n) ? l.n : 'info')
        // Siempre como texto, nunca como HTML.
        el.textContent = l.t
        const linea = { t: l.t, n: l.n, el }
        el.hidden = !pasaFiltro(linea)
        lineas.push(linea)
        frag.appendChild(el)
        if(!el.hidden){
            nuevas++
        }
    }
    caja.appendChild(frag)
    if(lineas.length > MAX_LINEAS){
        const sobran = lineas.splice(0, lineas.length - MAX_LINEAS)
        const alto = caja.scrollHeight
        for(const l of sobran){
            l.el.remove()
        }
        if(!siguiendo()){
            // Que no salte lo que el jugador está leyendo.
            caja.scrollTop -= alto - caja.scrollHeight
        }
    }
    if(siguiendo()){
        alFinal()
    } else if(nuevas > 0){
        irAbajo.textContent = t('nuevas', { n: nuevas })
        irAbajo.hidden = false
    }
    contar()
}

function refiltrar(){
    for(const l of lineas){
        l.el.hidden = !pasaFiltro(l)
    }
    contar()
    if(siguiendo()){
        alFinal()
    }
}

function estado(clase, texto){
    const e = $('estado')
    e.className = 'estado ' + clase
    e.textContent = texto
}

function mensaje(texto, error){
    const m = $('mensaje')
    m.textContent = texto
    m.classList.toggle('error', !!error)
}

// --- Eventos ---

caja.addEventListener('scroll', () => {
    pegado = caja.scrollHeight - caja.scrollTop - caja.clientHeight < 24
    if(pegado && !pausado){
        nuevas = 0
        irAbajo.hidden = true
    } else if(!pegado && irAbajo.hidden){
        irAbajo.textContent = t('abajo')
        irAbajo.hidden = false
    }
})

irAbajo.addEventListener('click', () => {
    pegado = true
    if(pausado){
        pausado = false
        botonPausar.setAttribute('aria-pressed', 'false')
        botonPausar.textContent = t('pausar')
    }
    alFinal()
})

for(const b of document.querySelectorAll('#filtros button')){
    b.addEventListener('click', () => {
        filtro = b.dataset.nivel
        for(const o of document.querySelectorAll('#filtros button')){
            o.setAttribute('aria-pressed', String(o === b))
        }
        refiltrar()
    })
}

let esperaBusqueda = null
buscar.addEventListener('input', () => {
    clearTimeout(esperaBusqueda)
    esperaBusqueda = setTimeout(() => {
        busqueda = buscar.value.trim().toLowerCase()
        refiltrar()
    }, 150)
})

verDebug.addEventListener('change', refiltrar)

botonPausar.addEventListener('click', () => {
    pausado = !pausado
    botonPausar.setAttribute('aria-pressed', String(pausado))
    botonPausar.textContent = pausado ? t('seguir') : t('pausar')
    if(!pausado){
        pegado = true
        alFinal()
    }
})

$('copiar').addEventListener('click', async () => {
    const texto = lineas.filter(l => !l.el.hidden).map(l => l.t).join('\n')
    if(await window.consola.copiar(texto)){
        mensaje(t('copiado'))
    }
})

$('limpiar').addEventListener('click', () => {
    for(const l of lineas){
        l.el.remove()
    }
    lineas = []
    mensaje('')
    alFinal()
    contar()
})

$('carpeta').addEventListener('click', () => window.consola.abrirCarpeta())

$('reportar').addEventListener('click', async () => {
    const b = $('reportar')
    b.disabled = true
    b.textContent = t('enviando')
    mensaje('')
    let r
    try {
        r = await window.consola.reportar()
    } catch(_e) {
        r = { ok: false, motivo: 'red' }
    }
    b.textContent = t('reportar')
    if(r?.ok){
        mensaje(t('enviado', { codigo: r.codigo }))
    } else {
        mensaje(r?.motivo === 'muchos' ? t('muchos') : t('noEnviado'), true)
        b.disabled = false
    }
})

document.addEventListener('keydown', e => {
    if((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f'){
        e.preventDefault()
        buscar.focus()
        buscar.select()
    } else if(e.key === 'Escape' && document.activeElement === buscar && buscar.value){
        buscar.value = ''
        busqueda = ''
        refiltrar()
    } else if(e.key === 'End' && document.activeElement !== buscar){
        pegado = true
        alFinal()
    }
})

// --- Mensajes del launcher ---

window.consola.al('consola:inicio', d => {
    T = { ...TEXTOS_BASE, ...(d?.textos ?? {}), titulo: d?.titulo ?? '' }
    $('titulo').textContent = d?.titulo ?? ''
    for(const l of lineas){
        l.el.remove()
    }
    lineas = []
    $('reportar').disabled = false
    $('reportar').classList.remove('destacado')
    mensaje('')
    pintarTextos()
    estado('jugando', t('jugando'))
    pegado = true
    alFinal()
})

window.consola.al('consola:lineas', lote => {
    if(Array.isArray(lote)){
        agregar(lote)
    }
})

window.consola.al('consola:fin', d => {
    const codigo = d?.codigo
    if(codigo != null && codigo !== 0){
        estado('caido', t('caido', { codigo }))
        $('reportar').classList.add('destacado')
    } else {
        estado('cerrado', t('cerrado'))
    }
})

pintarTextos()
estado('esperando', t('esperando'))
