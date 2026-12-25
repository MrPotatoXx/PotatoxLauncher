/**
 * Pestaña Carpetas: mundos, respaldos, capturas y verificar archivos.
 * Parte de inicio.js (se carga después de iniciorendimiento.js, comparte su ámbito global).
 */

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
