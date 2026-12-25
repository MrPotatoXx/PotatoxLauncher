/**
 * "Enviar este error": manda al servidor del admin lo que pasó, solo cuando el
 * jugador aprieta el botón. Antes de enviar se sacan los tokens de las cuentas y
 * la carpeta de usuario de Windows. De la cuenta solo va el nombre de Minecraft.
 *
 * POST <BASE>/reporte (la misma base que noticias.json), JSON, máximo 512 KB.
 */
const os   = require('os')
const fs   = require('fs-extra')
const { app } = require('@electron/remote')
const ConfigManager = require('./configmanager')
const Servidor = require('./servidor')
const Registro = require('./registro')
const { LoggerUtil } = require('helios-core')

const logger = LoggerUtil.getLogger('Reporte')

const MAX_LOG = 200000
const MAX_CUERPO = 512 * 1024
const TIMEOUT = 20000

function escaparRegex(s){
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Todos los tokens guardados de las cuentas (Minecraft y Microsoft). */
function tokensGuardados(){
    const tokens = new Set()
    const recorrer = (obj) => {
        if(obj == null || typeof obj !== 'object'){
            return
        }
        for(const [k, v] of Object.entries(obj)){
            if(typeof v === 'string' && /token/i.test(k) && v.length >= 8){
                tokens.add(v)
            } else if(typeof v === 'object'){
                recorrer(v)
            }
        }
    }
    try {
        recorrer(ConfigManager.getAuthAccounts())
    } catch(_err) {
        // Sin cuentas, nada que sacar.
    }
    return [...tokens]
}

/**
 * Saca tokens de acceso y la carpeta de usuario de un texto.
 *
 * @param {string} texto
 * @returns {string}
 */
function limpiar(texto){
    if(texto == null){
        return ''
    }
    let t = String(texto)
    for(const token of tokensGuardados()){
        t = t.split(token).join('**********')
    }
    t = t
        // --accessToken xxx en los argumentos del juego.
        .replace(/(--accessToken\s+)\S+/gi, '$1**********')
        // "access_token": "xxx", accessToken=xxx, refresh_token: xxx...
        .replace(/((?:access|refresh|id)_?token["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, '$1**********')
        .replace(/(Bearer\s+)[\w.~+/=-]+/gi, '$1**********')
        // JWT (los tokens de Minecraft y Xbox lo son).
        .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '**********')
        // Refresh tokens de Microsoft.
        .replace(/\bM\.C\d+_[\w.!*$-]+/g, '**********')

    // Carpeta de usuario: C:\Users\nombre, con \ o / y también escapada en JSON.
    const home = os.homedir()
    if(home && home.length > 3){
        const variantes = new Set([home, home.replace(/\\/g, '/'), home.replace(/\\/g, '\\\\')])
        for(const v of variantes){
            t = t.replace(new RegExp(escaparRegex(v), 'gi'), '%USERPROFILE%')
        }
    }
    t = t.replace(/([A-Za-z]:(?:\\\\|\\|\/)+Users(?:\\\\|\\|\/)+)[^\\/\s"':*?<>|]+/gi, '$1<usuario>')
    return t
}

async function logLauncher(){
    try {
        return await fs.readFile(Registro.archivo, 'utf8')
    } catch(_err) {
        return ''
    }
}

function ultimos(texto, n){
    return texto.length > n ? texto.substring(texto.length - n) : texto
}

/**
 * Arma el log a enviar: la consola del launcher y, si hay, el final del log del juego.
 * El juego tiene prioridad: queda entero hasta la mitad del espacio.
 */
async function armarLog(logJuego, max){
    const juego = logJuego ? ultimos(String(logJuego), Math.floor(max / 2)) : ''
    const encabezadoJuego = juego ? '\n\n===== Juego (final del log) =====\n' : ''
    const encabezadoLauncher = '===== Launcher =====\n'
    const espacio = max - juego.length - encabezadoJuego.length - encabezadoLauncher.length
    const launcher = ultimos(await logLauncher(), Math.max(0, espacio))
    return encabezadoLauncher + launcher + encabezadoJuego + juego
}

function textoPlano(html){
    return String(html ?? '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<[^>]*>/g, '')
        .replace(/&nbsp;/g, ' ')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, '\'')
        .replace(/&amp;/g, '&')
        .trim()
}

function ramTexto(id){
    const total = Math.round(os.totalmem() / (1024 ** 3) * 10) / 10
    let asignada = null
    try {
        asignada = id ? ConfigManager.getMaxRAM(id) : null
    } catch(_err) {
        // Sin configuración para ese id.
    }
    return asignada ? `${total} GB en el PC, ${asignada} asignada` : `${total} GB en el PC`
}

/**
 * Envía el reporte.
 *
 * @param {Object} d
 * @param {string} d.titulo Título del aviso.
 * @param {string} d.mensaje Lo que se mostró (puede traer HTML).
 * @param {string} [d.id] Servidor o instancia (para la RAM y el Java).
 * @param {string} [d.donde] Nombre del servidor o instancia.
 * @param {string} [d.version] Minecraft y loader.
 * @param {string} [d.java] Si no se pasa, el Java elegido para ese id.
 * @param {string} [d.logJuego] Final del log del juego, si fue una caída.
 * @returns {Promise<{ok: true, codigo: string} | {ok: false, motivo: 'muchos'|'grande'|'red'}>}
 */
exports.enviar = async function(d){
    let java = d.java
    if(java == null && d.id){
        try {
            java = ConfigManager.getJavaExecutable(d.id)
        } catch(_err) {
            java = null
        }
    }
    const cuerpo = {
        jugador: ConfigManager.getSelectedAccount()?.displayName ?? '',
        launcher: app.getVersion(),
        so: limpiar(`${os.version?.() ?? os.type()} ${os.release()} (${process.arch})`),
        ram: ramTexto(d.id),
        donde: limpiar(d.donde ?? d.id ?? ''),
        version: limpiar(d.version ?? ''),
        java: limpiar(java ?? 'no elegido'),
        titulo: limpiar(textoPlano(d.titulo)),
        mensaje: limpiar(textoPlano(d.mensaje)),
        log: ''
    }

    // Que entre en 512 KB aunque el log tenga caracteres de varios bytes.
    let max = MAX_LOG
    let json
    do {
        cuerpo.log = limpiar(await armarLog(d.logJuego, max))
        json = JSON.stringify(cuerpo)
        max = Math.floor(max * 0.75)
    } while(Buffer.byteLength(json) > MAX_CUERPO - 1024 && max > 1000)

    try {
        const res = await fetch(Servidor.url('reporte'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: json,
            signal: AbortSignal.timeout(TIMEOUT)
        })
        if(res.status === 200){
            const r = await res.json().catch(() => null)
            if(r?.ok && r.codigo){
                logger.info(`Reporte enviado, código ${r.codigo}.`)
                return { ok: true, codigo: String(r.codigo) }
            }
        }
        logger.warn(`El servidor no aceptó el reporte (HTTP ${res.status}).`)
        return { ok: false, motivo: res.status === 429 ? 'muchos' : (res.status === 413 ? 'grande' : 'red') }
    } catch(err) {
        logger.warn('No se pudo enviar el reporte.', err.message)
        return { ok: false, motivo: 'red' }
    }
}

exports.limpiar = limpiar
