/**
 * Inicio: "Mis instancias" y "Mis servidores" (los propios, no los de Potatox),
 * lado a lado. Cada columna tiene siempre 2 casillas del mismo alto, haya 0 o 20:
 * las 2 más jugadas (o, sin datos, las últimas usadas) y, si faltan, una casilla
 * punteada para agregar. Si sobran, "Ver todas (N)" arriba a la derecha.
 *
 * Las veces jugado se cuentan al apretar Jugar (landing.js) y, para los servidores,
 * también al entrar desde el menú Multijugador del juego (landinglanzar.js, por el log).
 * Parte de inicio.js: comparte su ámbito global (se carga al final).
 */
const Frecuentes = require('./assets/js/frecuentes')

const CASILLAS_INICIO = 2

/* ---------- Casillas ---------- */

/**
 * Casilla de 64 px: ícono de 40, nombre, subtítulo y Jugar. Clic o Enter en la
 * casilla abre el detalle; Jugar juega.
 */
function casillaInicio({ icono, nombre, detalle, ver, verTitulo, jugar }){
    const c = el('div', 'casillaInicio')
    c.tabIndex = 0
    c.setAttribute('role', 'button')
    c.title = verTitulo
    const textos = el('span', 'casillaTextos')
    textos.append(el('span', 'casillaNombre', nombre), detalle)
    const boton = el('button', 'botonPrincipal', tMios('jugar'))
    boton.type = 'button'
    boton.disabled = jugar == null
    boton.addEventListener('click', e => {
        e.stopPropagation()
        jugar?.()
    })
    c.append(icono, textos, boton)
    c.addEventListener('click', ver)
    c.addEventListener('keydown', e => {
        if(e.target === c && (e.key === 'Enter' || e.key === ' ')){
            e.preventDefault()
            ver()
        }
    })
    return c
}

/** Casilla punteada "+ Nueva instancia" / "+ Agregar servidor". */
function casillaAgregar(texto, accion){
    const c = el('button', 'casillaInicio casillaAgregar')
    c.type = 'button'
    c.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>'
    c.append(document.createTextNode(texto))
    c.addEventListener('click', accion)
    return c
}

/** Lugar vacío del mismo alto, para que las dos columnas queden parejas. */
function casillaVacia(){
    const c = el('div', 'casillaInicio casillaVacia')
    c.setAttribute('aria-hidden', 'true')
    return c
}

/** Las elegidas y, hasta completar 2, la de agregar y una vacía. */
function llenarCasillas(lista, casillas, agregar){
    const hijos = [...casillas]
    if(hijos.length < CASILLAS_INICIO){
        hijos.push(agregar())
    }
    while(hijos.length < CASILLAS_INICIO){
        hijos.push(casillaVacia())
    }
    lista.replaceChildren(...hijos)
}

function enlaceVerTodos(boton, total, clave, accion){
    boton.hidden = total <= CASILLAS_INICIO
    boton.textContent = tInicio(clave, { n: total })
    boton.onclick = accion
}

/* ---------- Mis instancias ---------- */

function pintarInstanciasInicio(){
    const todas = Instancias.listar().sort(ORDENES_INSTANCIAS.reciente)
    const elegidas = Frecuentes.ordenar(todas, i => ({ veces: i.vecesJugada, ultima: i.ultimaVez })).slice(0, CASILLAS_INICIO)
    llenarCasillas(document.getElementById('inicioInstancias'), elegidas.map(casillaInstancia),
        () => casillaAgregar(tInicio('nuevaInstancia'), () => abrirCrear()))
    enlaceVerTodos(document.getElementById('verTodasInstancias'), todas.length, 'verTodasN', () => irA('instancias'))
}

function casillaInstancia(inst){
    const icono = el('span', 'casillaIcono iconoLoader')
    pintarIconoInstancia(icono, inst)
    const uso = textoUsoInstancia(inst)
    return casillaInicio({
        icono,
        nombre: inst.nombre,
        detalle: el('span', 'casillaDetalle', [`${nombreLoader(inst.loader)} ${inst.mc}`, uso].filter(Boolean).join(' · ')),
        ver: () => abrirInstancia(inst.id),
        verTitulo: tInicio('verInstancia'),
        jugar: () => lanzarInstancia(inst.id)
    })
}

/* ---------- Mis servidores ---------- */

function pintarMiosInicio(){
    const uso = ConfigManager.getUsoServidores()
    const elegidos = Frecuentes.ordenar(misServidores, s => uso[claveUsoMio(s.direccion)]).slice(0, CASILLAS_INICIO)
    llenarCasillas(document.getElementById('inicioMisServidores'), elegidos.map(casillaMio),
        () => casillaAgregar(tInicio('agregarServidor'), () => abrirModalMio()))
    enlaceVerTodos(document.getElementById('verTodosMios'), misServidores.length, 'verTodosN', verMisServidores)
}

function casillaMio(s){
    const inst = s.instancias[0]
    // Ping solo a los que se muestran (la sección Servidores hace ping a todos).
    if(!estadosMios.has(s.clave)){
        estadosMios.set(s.clave, null)
        pingMio(s)
    }
    const estado = estadosMios.get(s.clave)
    const icono = iconoMio(s, estado)
    icono.classList.add('casillaIcono')
    const donde = inst ? tMios('enInstancia', { nombre: inst.nombre }) : tMios('sinInstancia')
    const detalle = el('span', 'casillaDetalle', `${donde} · `)
    detalle.append(chipMio(estado))
    return casillaInicio({
        icono,
        nombre: s.nombre,
        detalle,
        ver: verMisServidores,
        verTitulo: tInicio('verServidor'),
        jugar: inst ? () => jugarMio(s, inst.id) : null
    })
}

/** Va a Servidores, a la parte de Mis servidores. */
function verMisServidores(){
    irA('servidores')
    document.querySelector('.cabezaMisServidores')?.scrollIntoView({ block: 'start' })
}

pintarInstanciasInicio()
pintarMiosInicio()
