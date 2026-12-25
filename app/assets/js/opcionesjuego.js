/**
 * Ajustes del juego (options.txt) de una carpeta: leer, editar y guardar sin
 * perder nada. Se respeta el orden de las líneas, las que no se conocen y el
 * formato de cada versión (comillas, true/false, números).
 *
 * Solo se cambian claves que ya existen en el archivo: cada versión de
 * Minecraft escribe las que conoce, así que nunca se agrega una opción que
 * esa versión no tiene.
 */
const fs   = require('fs-extra')
const path = require('path')

const ARCHIVO = 'options.txt'

function archivoDe(carpeta){
    return path.join(carpeta, ARCHIVO)
}

/**
 * @param {string} texto Contenido de options.txt.
 * @returns {Array<{clave: string|null, valor: string|null, linea: string}>}
 */
function parsear(texto){
    return texto.split(/\r?\n/).map(linea => {
        const i = linea.indexOf(':')
        if(i <= 0){
            return { clave: null, valor: null, linea }
        }
        return { clave: linea.slice(0, i), valor: linea.slice(i + 1), linea }
    })
}

/**
 * Lee options.txt. null si la carpeta todavía no lo tiene.
 *
 * @returns {Promise<{valores: Object<string, string>, orden: string[]}|null>}
 */
exports.leer = async function(carpeta){
    const archivo = archivoDe(carpeta)
    if(!await fs.pathExists(archivo)){
        return null
    }
    const lineas = parsear(await fs.readFile(archivo, 'utf8'))
    const valores = {}
    const orden = []
    for(const l of lineas){
        if(l.clave != null && !(l.clave in valores)){
            valores[l.clave] = l.valor
            orden.push(l.clave)
        }
    }
    return { valores, orden }
}

/**
 * Aplica los cambios sobre el archivo que hay ahora en disco (no sobre una copia
 * vieja) y deja options.txt.bak con lo anterior.
 *
 * @param {string} carpeta
 * @param {Object<string, string>} cambios clave → valor crudo, ya con el formato del archivo.
 * @returns {Promise<number>} Cuántas líneas cambiaron.
 */
exports.guardar = async function(carpeta, cambios){
    const archivo = archivoDe(carpeta)
    const texto = await fs.readFile(archivo, 'utf8')
    const salto = texto.includes('\r\n') ? '\r\n' : '\n'
    let n = 0
    const lineas = parsear(texto).map(l => {
        if(l.clave != null && Object.prototype.hasOwnProperty.call(cambios, l.clave) && cambios[l.clave] !== l.valor){
            n++
            return `${l.clave}:${cambios[l.clave]}`
        }
        return l.linea
    })
    if(n === 0){
        return 0
    }
    await fs.copy(archivo, archivo + '.bak', { overwrite: true })
    const tmp = archivo + '.tmp'
    await fs.writeFile(tmp, lineas.join(salto), 'utf8')
    await fs.move(tmp, archivo, { overwrite: true })
    return n
}

/* ---------- Formato de los valores ---------- */

/** "true", true, "\"true\"" → true. */
exports.esVerdadero = function(crudo){
    return String(crudo).replace(/"/g, '') === 'true'
}

/** Mismo formato que el valor original (con o sin comillas). */
exports.conFormato = function(original, valor){
    const comillas = /^".*"$/.test(String(original ?? ''))
    return comillas ? `"${valor}"` : String(valor)
}

exports.sinComillas = function(crudo){
    return String(crudo ?? '').replace(/^"(.*)"$/, '$1')
}

/** Número con el mismo estilo del original: entero o decimal. */
exports.numeroConFormato = function(original, valor){
    const decimal = /[.eE]/.test(String(original ?? ''))
    if(!decimal){
        return String(Math.round(valor))
    }
    const s = String(Math.round(valor * 1e6) / 1e6)
    return s.includes('.') ? s : s + '.0'
}

/* ---------- Teclas ---------- */

/**
 * Las teclas van en líneas key_<acción>:<tecla>[:<modificador>] (Forge agrega el
 * modificador). Las versiones anteriores a la 1.13 usaban números de LWJGL: esas
 * se muestran pero no se editan.
 */
exports.esTecla = clave => clave.startsWith('key_')

exports.teclaDe = function(crudo){
    const s = exports.sinComillas(crudo)
    const i = s.indexOf(':')
    return i < 0 ? { tecla: s, resto: '' } : { tecla: s.slice(0, i), resto: s.slice(i) }
}

exports.teclasModernas = function(valores){
    return Object.keys(valores).filter(exports.esTecla).some(k => /^key\.(keyboard|mouse)\./.test(exports.teclaDe(valores[k]).tecla))
}

exports.ARCHIVO = ARCHIVO
