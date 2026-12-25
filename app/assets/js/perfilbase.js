/**
 * Perfil base: una copia de los ajustes del juego (options.txt y afines) guardada
 * en el launcher, para usarla en las instancias nuevas y en los servidores la
 * primera vez que se abren. Nunca pisa ajustes que ya existen, salvo que se pida
 * (y entonces deja respaldo .bak).
 *
 * Entre versiones de Minecraft: el juego actualiza solo un options.txt más viejo
 * y descarta las opciones que no conoce, así que se copia tal cual. Las teclas de
 * mods también: si el mod no está, Minecraft las ignora.
 */
const fs   = require('fs-extra')
const path = require('path')
const ConfigManager = require('./configmanager')

const ARCHIVOS = ['options.txt', 'optionsof.txt', 'optionsshaders.txt']

function dir(){
    return path.join(ConfigManager.getLauncherDirectory(), 'perfil-base')
}
exports.dir = dir

const archivoMeta = () => path.join(dir(), 'perfil.json')
const archivoOpciones = () => path.join(dir(), 'options.txt')

/**
 * @returns {Promise<{nombre: string, mc: string|null, fecha: string}|null>} null si no hay perfil.
 */
exports.estado = async function(){
    if(!await fs.pathExists(archivoOpciones())){
        return null
    }
    try {
        return await fs.readJson(archivoMeta())
    } catch(_err) {
        return { nombre: null, mc: null, fecha: null }
    }
}

/**
 * Guarda como perfil base los ajustes de una carpeta de juego.
 *
 * @param {string} carpeta Carpeta de la instancia o servidor (con options.txt).
 * @param {{nombre: string, mc: string|null}} origen
 */
exports.guardarDesde = async function(carpeta, origen){
    if(!await fs.pathExists(path.join(carpeta, 'options.txt'))){
        throw Object.assign(new Error('Sin options.txt'), { sinAjustes: true })
    }
    const tmp = dir() + '.tmp'
    await fs.remove(tmp)
    await fs.ensureDir(tmp)
    for(const a of ARCHIVOS){
        if(await fs.pathExists(path.join(carpeta, a))){
            await fs.copy(path.join(carpeta, a), path.join(tmp, a))
        }
    }
    await fs.writeJson(path.join(tmp, 'perfil.json'), { nombre: origen.nombre, mc: origen.mc ?? null, fecha: new Date().toISOString() })
    await fs.remove(dir())
    await fs.move(tmp, dir())
}

/**
 * Copia el perfil a una carpeta de juego.
 *
 * @param {string} carpeta Carpeta de la instancia o servidor.
 * @param {{forzar?: boolean}} o Sin forzar, no hace nada si ya hay options.txt.
 * @returns {Promise<{aplicado: boolean, respaldo: string|null}>}
 */
exports.aplicar = async function(carpeta, o = {}){
    if(!await fs.pathExists(archivoOpciones())){
        return { aplicado: false, respaldo: null }
    }
    const destino = path.join(carpeta, 'options.txt')
    if(!o.forzar && await fs.pathExists(destino)){
        return { aplicado: false, respaldo: null }
    }
    await fs.ensureDir(carpeta)
    const marca = new Date().toISOString().replace(/[:.]/g, '-')
    let respaldo = null
    for(const a of ARCHIVOS){
        const origen = path.join(dir(), a)
        if(!await fs.pathExists(origen)){
            continue
        }
        const dest = path.join(carpeta, a)
        if(await fs.pathExists(dest)){
            const bak = `${dest}.${marca}.bak`
            await fs.copy(dest, bak)
            if(a === 'options.txt'){
                respaldo = bak
            }
        }
        await fs.copy(origen, dest, { overwrite: true })
    }
    return { aplicado: true, respaldo }
}
