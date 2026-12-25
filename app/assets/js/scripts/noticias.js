/**
 * Apartado de Noticias: la destacada arriba, filtros por etiqueta o servidor, la
 * grilla y el lector dentro del mismo apartado. Las noticias vienen de
 * noticias.json (las carga inicio.js en noticiasCache).
 *
 * Campos opcionales que usa este apartado:
 * - "destacada": true  → va arriba (la más reciente de las destacadas; si no hay
 *   ninguna, la más reciente de todas).
 * - "autor": "texto"   → se muestra junto a la fecha.
 */

const loggerNoticias = LoggerUtil.getLogger('Noticias')

let filtroNoticias = null       // { tipo: 'etiqueta'|'servidor', valor } o null = todas
let origenLector = 'noticias'   // a dónde vuelve "Volver" desde el lector

/** Identificador estable de una noticia (para saber si ya se leyó). */
function idNoticia(n){
    return n.id != null ? String(n.id) : `${n.fecha ?? ''}|${n.titulo ?? ''}`
}

function ordenadas(){
    return [...noticiasCache].sort((a, b) => String(b.fecha ?? '').localeCompare(String(a.fecha ?? '')))
}

function nombreServidorNoticia(id){
    return servidorPorId(id)?.rawServer.name ?? id
}

/* ---------- Leídas ---------- */

function leidas(){
    let l = ConfigManager.getNoticiasLeidas()
    if(l == null){
        // Primera vez: solo cuentan como nuevas las de las últimas dos semanas.
        const limite = Date.now() - 14 * 24 * 3600 * 1000
        l = noticiasCache.filter(n => !n.fecha || new Date(n.fecha).getTime() < limite).map(idNoticia)
        ConfigManager.setNoticiasLeidas(l)
        ConfigManager.save()
    }
    return new Set(l)
}

function marcarLeida(n){
    const l = leidas()
    const id = idNoticia(n)
    if(!l.has(id)){
        // Solo se guardan las que siguen existiendo, para que la lista no crezca sin fin.
        const vigentes = new Set(noticiasCache.map(idNoticia))
        ConfigManager.setNoticiasLeidas([...l, id].filter(x => vigentes.has(x)))
        ConfigManager.save()
    }
    pintarContadorNoticias()
}

function pintarContadorNoticias(){
    const c = document.getElementById('noticiasSinLeer')
    if(noticiasCache.length === 0){
        c.hidden = true
        return
    }
    const l = leidas()
    const n = noticiasCache.filter(x => !l.has(idNoticia(x))).length
    c.hidden = n === 0
    c.textContent = n
    c.title = Lang.queryJS('inicio.noticiasPagina.sinLeer', { n })
}

/* ---------- Portada ---------- */

function fechaYAutor(n){
    return [n.fecha ? fechaCorta(n.fecha) : null, n.autor ? Lang.queryJS('inicio.noticiasPagina.porAutor', { autor: n.autor }) : null].filter(Boolean).join(' · ')
}

function imagenNoticia(n, clase){
    const img = el('img', clase)
    img.alt = ''
    img.src = n.imagen ? Servidor.imagen(n.imagen) : `${IMG}/noticia-default.jpg`
    img.onerror = () => {
        img.onerror = null
        img.src = `${IMG}/noticia-default.jpg`
    }
    return img
}

function pintarDestacada(n, sinLeer){
    const caja = document.getElementById('noticiaDestacada')
    caja.hidden = n == null
    if(n == null){
        return
    }
    const textos = el('div', 'destacadaTextos')
    const etiqueta = el('span', 'destacadaEtiqueta')
    const partes = [n.destacada === true ? Lang.queryJS('inicio.noticiasPagina.destacada') : null, n.etiqueta ?? null, n.servidor ? nombreServidorNoticia(n.servidor) : null].filter(Boolean)
    etiqueta.textContent = [...new Set(partes)].join(' · ')
    if(sinLeer){
        etiqueta.prepend(el('span', 'puntoNuevo'))
    }
    textos.append(etiqueta, el('h2', 'destacadaTitulo', n.titulo ?? ''))
    if(n.resumen){
        textos.append(el('p', 'destacadaResumen', n.resumen))
    }
    const pie = el('div', 'destacadaPie')
    pie.append(el('span', 'textoSuave', fechaYAutor(n)))
    const leer = el('button', 'botonPrincipal', Lang.queryJS('inicio.noticiasPagina.leer'))
    leer.type = 'button'
    leer.addEventListener('click', () => abrirNoticia(n, 'noticias'))
    pie.append(leer)
    if(n.servidor && servidorPorId(n.servidor)){
        const ir = el('button', 'botonSecundario', tInicio('noticiaIrServidor'))
        ir.type = 'button'
        ir.addEventListener('click', () => abrirServidor(n.servidor))
        pie.append(ir)
    }
    textos.append(pie)
    caja.replaceChildren(imagenNoticia(n, 'destacadaImagen'), textos)
}

function pintarFiltros(){
    const caja = document.getElementById('noticiasFiltros')
    const opciones = [{ tipo: null, valor: null, texto: Lang.queryJS('inicio.noticiasPagina.todas') }]
    const vistos = new Set()
    for(const n of ordenadas()){
        if(n.etiqueta && !vistos.has('e:' + n.etiqueta)){
            vistos.add('e:' + n.etiqueta)
            opciones.push({ tipo: 'etiqueta', valor: n.etiqueta, texto: n.etiqueta })
        }
    }
    for(const n of ordenadas()){
        if(n.servidor && !vistos.has('s:' + n.servidor)){
            vistos.add('s:' + n.servidor)
            const texto = nombreServidorNoticia(n.servidor)
            // Si una etiqueta ya se llama igual que el servidor, no se repite.
            if(!vistos.has('e:' + texto)){
                opciones.push({ tipo: 'servidor', valor: n.servidor, texto })
            }
        }
    }
    caja.hidden = opciones.length <= 2
    caja.replaceChildren(...opciones.map(o => {
        const b = el('button', 'chipFiltro', o.texto)
        b.type = 'button'
        const activo = (filtroNoticias == null && o.tipo == null) || (filtroNoticias != null && filtroNoticias.tipo === o.tipo && filtroNoticias.valor === o.valor)
        b.setAttribute('aria-pressed', activo ? 'true' : 'false')
        b.addEventListener('click', () => {
            filtroNoticias = o.tipo == null ? null : { tipo: o.tipo, valor: o.valor }
            pintarNoticias()
        })
        return b
    }))
}

function pasaFiltro(n){
    if(filtroNoticias == null){
        return true
    }
    if(filtroNoticias.tipo === 'etiqueta'){
        return n.etiqueta === filtroNoticias.valor || (n.servidor && nombreServidorNoticia(n.servidor) === filtroNoticias.valor)
    }
    return n.servidor === filtroNoticias.valor
}

function pintarNoticias(){
    try {
        pintarContadorNoticias()
        const todas = ordenadas()
        const l = leidas()
        const destacada = filtroNoticias == null ? (todas.find(n => n.destacada === true) ?? todas[0] ?? null) : null
        pintarDestacada(destacada, destacada != null && !l.has(idNoticia(destacada)))
        pintarFiltros()
        const resto = todas.filter(n => n !== destacada && pasaFiltro(n))
        document.getElementById('noticiasGrilla').replaceChildren(...resto.map(n => {
            const t = tarjetaNoticia(n)
            if(!l.has(idNoticia(n))){
                t.setAttribute('nueva', '')
            }
            return t
        }))
        document.getElementById('noticiasVacio').hidden = todas.length > 0
    } catch(err) {
        loggerNoticias.warn('No se pudieron pintar las noticias.', err)
    }
}

/* ---------- Lector ---------- */

function mostrarLector(si){
    document.getElementById('noticiasPortada').hidden = si
    document.getElementById('noticiaLector').hidden = !si
}

/** Al entrar desde la barra lateral se ve la portada. */
function alEntrarNoticias(){
    mostrarLector(false)
    pintarNoticias()
}

/**
 * Abre una noticia completa en el apartado de Noticias.
 *
 * @param {Object} n La noticia.
 * @param {string} origen Sección a la que vuelve "Volver".
 */
function abrirNoticia(n, origen = 'noticias'){
    origenLector = origen
    if(seccionActual !== 'noticias'){
        irA('noticias')
    }
    const img = document.getElementById('noticiaImagenCompleta')
    img.hidden = !n.imagen
    if(n.imagen){
        img.onerror = () => {
            img.hidden = true
        }
        img.src = Servidor.imagen(n.imagen)
    }
    const etiqueta = document.getElementById('noticiaEtiquetaCompleta')
    etiqueta.textContent = n.etiqueta ?? ''
    etiqueta.hidden = !n.etiqueta
    document.getElementById('noticiaFechaCompleta').textContent = fechaYAutor(n)
    document.getElementById('noticiaTituloCompleto').textContent = n.titulo ?? ''
    document.getElementById('noticiaContenido').replaceChildren(Markdown.renderizar(n.contenido || n.resumen || ''))
    const verMas = document.getElementById('noticiaVerMas')
    const link = typeof n.link === 'string' && /^https?:\/\//i.test(n.link) ? n.link : null
    verMas.hidden = link == null
    if(link){
        verMas.href = link
    }
    const ir = document.getElementById('noticiaIrServidor')
    ir.hidden = !(n.servidor && servidorPorId(n.servidor))
    ir.onclick = () => abrirServidor(n.servidor)
    mostrarLector(true)
    document.getElementById('contenido').scrollTop = 0
    marcarLeida(n)
}

document.querySelector('[data-accion="verNoticias"]').addEventListener('click', () => irA('noticias'))

document.getElementById('noticiaVolver').addEventListener('click', () => {
    if(origenLector === 'noticias'){
        mostrarLector(false)
        pintarNoticias()
    } else {
        irA(origenLector)
    }
})
