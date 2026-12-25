/**
 * Instancias propias: tarjetas, crear y editar, y la vista de cada instancia.
 * Parte de inicio.js (se carga justo después, comparte su ámbito global).
 */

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
const menuInstancia = crearMenuFlotante(document.getElementById('menuInstancia'))

function abrirMenuInstancia(inst, x, y, tarjeta){
    const it = (clave, fn, op) => menuInstancia.item(tInicio('menuInstancia.' + clave), fn, op)
    menuInstancia.abrir([
        it('jugar', () => lanzarInstancia(inst.id)),
        it('abrir', () => abrirInstancia(inst.id)),
        it('carpeta', () => shell.openPath(Instancias.carpeta(inst.id))),
        it('duplicar', () => {
            abrirInstancia(inst.id)
            seccionInstancia.querySelector('[data-accion="duplicar"]').click()
        }),
        'separador',
        it('borrar', () => {
            abrirInstancia(inst.id)
            seccionInstancia.querySelector('[data-accion="borrar"]').click()
        }, { peligro: true })
    ], { x, y, origen: tarjeta })
}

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
            confirmar(tInicio('modBorrarTitulo', { nombre: HtmlSeguro.escapar(m.nombre) }), tInicio('modBorrarTexto'), tInicio('borrarSi'), async () => {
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
    confirmar(tInicio('borrarTitulo', { nombre: HtmlSeguro.escapar(inst.nombre) }), tInicio('borrarTexto'), tInicio('borrarSi'), async () => {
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
