/**
 * Nombres de las teclas de mods: options.txt guarda la clave de traducción
 * (key_<clave>), y el texto está en assets/<mod>/lang/<idioma>.json del jar del
 * mod. Acá se leen solo esos archivos (y el nombre del mod) sin cargar el jar
 * entero: se lee el directorio central del zip y las entradas que hacen falta.
 *
 * Lo leído se guarda en memoria por archivo (ruta + tamaño + fecha).
 */
const fs   = require('fs/promises')
const path = require('path')
const zlib = require('zlib')

const cache = new Map()

// Solo se guardan los idiomas que el launcher puede mostrar.
const IDIOMAS_UTILES = new Set(['es_cl', 'es_es', 'es_mx', 'es_ar', 'en_us'])

/* ---------- Zip mínimo ---------- */

async function entradas(fh, tam){
    const largoCola = Math.min(tam, 65557)
    const cola = Buffer.alloc(largoCola)
    await fh.read(cola, 0, largoCola, tam - largoCola)
    let eocd = -1
    for(let i = largoCola - 22; i >= 0; i--){
        if(cola.readUInt32LE(i) === 0x06054b50){
            eocd = i
            break
        }
    }
    if(eocd < 0){
        return new Map()
    }
    const total = cola.readUInt16LE(eocd + 10)
    const largoCd = cola.readUInt32LE(eocd + 12)
    const inicioCd = cola.readUInt32LE(eocd + 16)
    if(inicioCd === 0xffffffff || inicioCd + largoCd > tam){
        return new Map()   // zip64: no hace falta para jars de mods
    }
    const cd = Buffer.alloc(largoCd)
    await fh.read(cd, 0, largoCd, inicioCd)
    const mapa = new Map()
    let p = 0
    for(let n = 0; n < total && p + 46 <= cd.length; n++){
        if(cd.readUInt32LE(p) !== 0x02014b50){
            break
        }
        const metodo = cd.readUInt16LE(p + 10)
        const comprimido = cd.readUInt32LE(p + 20)
        const largoNombre = cd.readUInt16LE(p + 28)
        const largoExtra = cd.readUInt16LE(p + 30)
        const largoComentario = cd.readUInt16LE(p + 32)
        const local = cd.readUInt32LE(p + 42)
        const nombre = cd.toString('utf8', p + 46, p + 46 + largoNombre)
        mapa.set(nombre, { metodo, comprimido, local })
        p += 46 + largoNombre + largoExtra + largoComentario
    }
    return mapa
}

async function leerEntrada(fh, e){
    const cabeza = Buffer.alloc(30)
    await fh.read(cabeza, 0, 30, e.local)
    if(cabeza.readUInt32LE(0) !== 0x04034b50){
        return null
    }
    const inicio = e.local + 30 + cabeza.readUInt16LE(26) + cabeza.readUInt16LE(28)
    const datos = Buffer.alloc(e.comprimido)
    await fh.read(datos, 0, e.comprimido, inicio)
    if(e.metodo === 0){
        return datos.toString('utf8')
    }
    if(e.metodo === 8){
        return zlib.inflateRawSync(datos).toString('utf8')
    }
    return null
}

/* ---------- Jar de un mod ---------- */

function nombreDelMod(archivos){
    if(archivos.fabric){
        try {
            const d = JSON.parse(archivos.fabric.replace(/[\r\n\t]+/g, ' '))
            return d.name ?? d.id ?? null
        } catch(_err) { /* sigue */ }
    }
    if(archivos.quilt){
        try {
            const d = JSON.parse(archivos.quilt).quilt_loader ?? {}
            return d.metadata?.name ?? d.id ?? null
        } catch(_err) { /* sigue */ }
    }
    if(archivos.forge){
        const m = /^\s*displayName\s*=\s*["']([^"']+)["']/m.exec(archivos.forge)
        if(m){
            return m[1]
        }
    }
    return null
}

/** "a=b" por línea (los .lang de antes de la 1.13). */
function leerLang(texto){
    const r = {}
    for(const linea of texto.split(/\r?\n/)){
        const i = linea.indexOf('=')
        if(i > 0 && !linea.startsWith('#')){
            r[linea.slice(0, i).trim()] = linea.slice(i + 1).trim()
        }
    }
    return r
}

/**
 * @returns {Promise<{mod: string|null, lang: Object<string, Object<string, string>>}>}
 *          lang: idioma → { clave → texto } (solo español y inglés).
 */
async function leerJar(ruta){
    const st = await fs.stat(ruta)
    const clave = `${ruta}|${st.size}|${st.mtimeMs}`
    if(cache.has(clave)){
        return cache.get(clave)
    }
    const r = { mod: null, lang: {} }
    const fh = await fs.open(ruta, 'r')
    try {
        const mapa = await entradas(fh, st.size)
        const leer = async n => mapa.has(n) ? leerEntrada(fh, mapa.get(n)) : null
        r.mod = nombreDelMod({
            fabric: await leer('fabric.mod.json'),
            quilt: await leer('quilt.mod.json'),
            forge: (await leer('META-INF/neoforge.mods.toml')) ?? (await leer('META-INF/mods.toml'))
        })
        for(const [nombre, e] of mapa){
            const m = /^assets\/[^/]+\/lang\/([a-z]{2}_[a-z]{2})\.(json|lang)$/i.exec(nombre)
            if(!m){
                continue
            }
            const idioma = m[1].toLowerCase()
            if(!IDIOMAS_UTILES.has(idioma)){
                continue
            }
            let datos
            try {
                const texto = await leerEntrada(fh, e)
                datos = m[2].toLowerCase() === 'json' ? JSON.parse(texto.replace(/^\uFEFF/, '')) : leerLang(texto)
            } catch(_err) {
                continue
            }
            const destino = r.lang[idioma] ?? (r.lang[idioma] = {})
            for(const [k, v] of Object.entries(datos)){
                if(typeof v === 'string'){
                    destino[k] = v
                }
            }
        }
    } finally {
        await fh.close()
    }
    cache.set(clave, r)
    return r
}

/**
 * Busca el nombre y el mod de cada tecla en los jars dados.
 *
 * @param {string[]} jars Rutas de jars de mods.
 * @param {string[]} ids Claves de traducción de las teclas (sin "key_").
 * @param {string[]} idiomas Idiomas en orden de preferencia, por ejemplo ['es_cl', 'es_es', 'en_us'].
 * @returns {Promise<Map<string, {nombre: string, mod: string|null}>>}
 */
exports.buscar = async function(jars, ids, idiomas){
    const faltan = new Set(ids)
    const r = new Map()
    for(const ruta of jars){
        if(faltan.size === 0){
            break
        }
        let jar
        try {
            jar = await leerJar(ruta)
        } catch(_err) {
            continue
        }
        for(const id of [...faltan]){
            for(const idioma of idiomas){
                const texto = jar.lang[idioma]?.[id]
                if(texto){
                    r.set(id, { nombre: texto.replace(/§./g, ''), mod: jar.mod ?? path.basename(ruta).replace(/\.jar(\.disabled)?$/i, '') })
                    faltan.delete(id)
                    break
                }
            }
        }
    }
    return r
}

/** Jars de una carpeta mods (sin entrar en subcarpetas). */
exports.jarsDe = async function(carpeta){
    try {
        const archivos = await fs.readdir(carpeta)
        return archivos.filter(a => /\.jar$/i.test(a)).map(a => path.join(carpeta, a))
    } catch(_err) {
        return []
    }
}

/* ---------- Nombre y versión de un mod (sin leer los idiomas) ---------- */

const cacheInfo = new Map()

function versionDelMod(archivos, manifiesto){
    if(archivos.fabric){
        try {
            return JSON.parse(archivos.fabric.replace(/[\r\n\t]+/g, ' ')).version ?? null
        } catch(_err) { /* sigue */ }
    }
    if(archivos.quilt){
        try {
            return JSON.parse(archivos.quilt).quilt_loader?.version ?? null
        } catch(_err) { /* sigue */ }
    }
    if(archivos.forge){
        const m = /^\s*version\s*=\s*["']([^"']+)["']/m.exec(archivos.forge)
        if(m && !m[1].includes('${')){
            return m[1]
        }
        const v = /^Implementation-Version:\s*(.+)$/m.exec(manifiesto ?? '')
        if(v){
            return v[1].trim()
        }
    }
    return null
}

/**
 * Nombre y versión de un mod leyendo solo su ficha (fabric.mod.json, mods.toml…).
 *
 * @param {string} ruta El jar.
 * @returns {Promise<{nombre: string|null, version: string|null}>}
 */
exports.infoMod = async function(ruta){
    let st
    try {
        st = await fs.stat(ruta)
    } catch(_err) {
        return { nombre: null, version: null }
    }
    const clave = `${ruta}|${st.size}|${st.mtimeMs}`
    if(cacheInfo.has(clave)){
        return cacheInfo.get(clave)
    }
    let r = { nombre: null, version: null }
    try {
        const fh = await fs.open(ruta, 'r')
        try {
            const mapa = await entradas(fh, st.size)
            const leer = async n => mapa.has(n) ? leerEntrada(fh, mapa.get(n)) : null
            const archivos = {
                fabric: await leer('fabric.mod.json'),
                quilt: await leer('quilt.mod.json'),
                forge: (await leer('META-INF/neoforge.mods.toml')) ?? (await leer('META-INF/mods.toml'))
            }
            r = { nombre: nombreDelMod(archivos), version: versionDelMod(archivos, archivos.forge ? await leer('META-INF/MANIFEST.MF') : null) }
        } finally {
            await fh.close()
        }
    } catch(_err) {
        // Jar raro o dañado: se muestra con el nombre del archivo.
    }
    cacheInfo.set(clave, r)
    return r
}
