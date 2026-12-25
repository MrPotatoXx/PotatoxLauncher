/**
 * Consola del juego en vivo.
 *
 * Lee la salida de Minecraft (stdout y stderr), la parte en líneas, le pone
 * un nivel (info, aviso, error, debug), saca los tokens y la manda en lotes a
 * la ventana de la consola, que abre el proceso principal.
 *
 * Solo logs del juego: el launcher no escribe aquí.
 */
const { ipcRenderer } = require('electron')

/** Líneas que se guardan para "Enviar este error". */
const MAX_GUARDADAS = 3000
/** Cada cuánto se manda un lote a la ventana (ms). */
const INTERVALO = 120
/** Una línea más larga que esto se corta (un log puede traer un JSON entero). */
const MAX_LARGO = 4000

const NIVELES = {
    TRACE: 'debug', DEBUG: 'debug',
    INFO: 'info',
    WARN: 'aviso', WARNING: 'aviso',
    ERROR: 'error', FATAL: 'error', SEVERE: 'error'
}

// [12:00:00] [Render thread/WARN]: ...  ·  [12:00:00] [main/INFO] [mod/]: ...
const RE_NIVEL = /\[[^\]\n]*\/(TRACE|DEBUG|INFO|WARN|WARNING|ERROR|FATAL|SEVERE)\]/
// 2024-01-01 12:00:00 WARN ...  ·  [WARN] ...  ·  WARNING: ...
const RE_NIVEL_SUELTO = /^(?:[\d:.\- T]+\s+)?\[?(TRACE|DEBUG|INFO|WARN|WARNING|ERROR|FATAL|SEVERE)\]?[:\s]/
// Líneas que siguen a la anterior: stack traces.
const RE_CONTINUA = /^(?:\s+at |\s*\.\.\. \d+ more|Caused by: |\s+Suppressed: |\t)/
const RE_ANSI = /\x1b\[[0-9;]*[A-Za-z]/g

function desescapar(s){
    return s
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"').replace(/&apos;/g, '\'')
        .replace(/&amp;/g, '&')
}

function contenido(xml, etiqueta){
    const m = xml.match(new RegExp(`<log4j:${etiqueta}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</log4j:${etiqueta}>`))
    return m ? desescapar(m[1]) : null
}

function atributo(xml, nombre){
    const m = xml.match(new RegExp(`${nombre}="([^"]*)"`))
    return m ? desescapar(m[1]) : ''
}

function hora(ms){
    const d = new Date(Number(ms))
    if(isNaN(d)){
        return '--:--:--'
    }
    return [d.getHours(), d.getMinutes(), d.getSeconds()].map(n => String(n).padStart(2, '0')).join(':')
}

/**
 * Convierte un evento XML de log4j en líneas legibles, como las de la
 * consola de Minecraft.
 */
function eventoXml(xml){
    const nivelCrudo = atributo(xml, 'level').toUpperCase()
    const nivel = NIVELES[nivelCrudo] ?? 'info'
    const hilo = atributo(xml, 'thread')
    const mensaje = contenido(xml, 'Message') ?? ''
    const error = contenido(xml, 'Throwable')
    const cabeza = `[${hora(atributo(xml, 'timestamp'))}] [${hilo}/${nivelCrudo || 'INFO'}]: `
    const lineas = mensaje.split(/\r?\n/).map((t, i) => ({ t: i === 0 ? cabeza + t : t, n: nivel }))
    if(error){
        for(const t of error.split(/\r?\n/)){
            if(t.trim()){
                lineas.push({ t, n: nivel === 'info' ? 'error' : nivel })
            }
        }
    }
    return lineas
}

/**
 * Parte los pedazos de salida en líneas con nivel. No toca la red ni la
 * ventana: se puede probar solo.
 */
class Analizador {

    constructor(){
        this.resto = { out: '', err: '' }
        this.xml = { out: null, err: null }
        this.ultimo = { out: 'info', err: 'error' }
    }

    /**
     * @param {string|Buffer} pedazo
     * @param {'out'|'err'} origen
     * @returns {Array<{t: string, n: string}>}
     */
    agregar(pedazo, origen = 'out'){
        const texto = this.resto[origen] + String(pedazo)
        const partes = texto.split(/\r?\n/)
        this.resto[origen] = partes.pop()
        return this._lineas(partes, origen)
    }

    /** Lo que quedó sin salto de línea al final (cuando el juego se cierra). */
    terminar(){
        const salida = []
        for(const origen of ['out', 'err']){
            const resto = this.resto[origen]
            this.resto[origen] = ''
            if(resto){
                salida.push(...this._lineas([resto], origen))
            }
            if(this.xml[origen] != null){
                salida.push({ t: this.xml[origen], n: 'info' })
                this.xml[origen] = null
            }
        }
        return salida
    }

    _lineas(partes, origen){
        const salida = []
        for(let linea of partes){
            linea = linea.replace(RE_ANSI, '')

            // log4j en XML: se junta el evento entero y se convierte.
            if(this.xml[origen] != null || linea.includes('<log4j:Event')){
                this.xml[origen] = (this.xml[origen] == null ? '' : this.xml[origen] + '\n') + linea
                if(this.xml[origen].includes('</log4j:Event>')){
                    const evento = eventoXml(this.xml[origen])
                    this.xml[origen] = null
                    if(evento.length){
                        this.ultimo[origen] = evento[0].n
                    }
                    salida.push(...evento)
                } else if(this.xml[origen].length > 200000){
                    // XML roto: no guardar para siempre.
                    salida.push({ t: this.xml[origen].slice(0, MAX_LARGO), n: 'info' })
                    this.xml[origen] = null
                }
                continue
            }

            if(!linea.trim()){
                continue
            }
            if(linea.length > MAX_LARGO){
                linea = linea.slice(0, MAX_LARGO) + ' …'
            }

            let nivel
            const m = linea.match(RE_NIVEL) ?? linea.match(RE_NIVEL_SUELTO)
            if(m){
                nivel = NIVELES[m[1].toUpperCase()]
            } else if(RE_CONTINUA.test(linea)){
                nivel = this.ultimo[origen] === 'info' ? 'error' : this.ultimo[origen]
            } else if(/^(?:Exception in thread|java\.lang\.\w+(?:Error|Exception)|\S+(?:Exception|Error): )/.test(linea)){
                nivel = 'error'
            } else if(origen === 'err'){
                // stderr sin nivel: casi siempre avisos de librerías.
                nivel = 'aviso'
            } else {
                nivel = this.ultimo[origen] === 'debug' ? 'debug' : 'info'
            }
            this.ultimo[origen] = nivel
            salida.push({ t: linea, n: nivel })
        }
        return salida
    }
}

// --- Sesiones (una por juego lanzado; puede haber varios abiertos) ---

/** @type {Map<number, Object>} */
const sesiones = new Map()
let siguienteId = 1
/** Sesiones terminadas que se guardan (para "Enviar este error" después de cerrar el juego). */
const MAX_TERMINADAS = 4

function limpiarTexto(texto){
    // reporte.js usa @electron/remote: se carga recién al usarlo.
    return require('./reporte').limpiar(texto)
}

function olvidarViejas(){
    const terminadas = [...sesiones.values()].filter(s => s.terminada)
    for(const s of terminadas.slice(0, Math.max(0, terminadas.length - MAX_TERMINADAS))){
        sesiones.delete(s.sid)
    }
}

/**
 * Empieza una consola nueva (una ventana por juego).
 *
 * @param {Object} d
 * @param {string} d.titulo Nombre del servidor o instancia.
 * @param {string} d.id Id del servidor o instancia (para el reporte).
 * @param {string} d.carpetaLogs Carpeta de logs del juego.
 * @param {Object} d.textos Textos de la ventana, ya traducidos.
 */
exports.iniciar = function(d){
    const s = {
        sid: siguienteId++,
        id: d.id,
        titulo: d.titulo,
        analizador: new Analizador(),
        cola: [],
        guardadas: [],
        terminada: false,
        timer: null
    }
    const mandar = () => {
        if(s.cola.length === 0){
            return
        }
        const lote = s.cola
        s.cola = []
        // Tokens y carpeta de usuario fuera, sobre líneas completas.
        const limpias = limpiarTexto(lote.map(l => l.t).join('\n')).split('\n')
        const salida = lote.map((l, i) => ({ t: limpias[i] ?? '', n: l.n }))
        s.guardadas.push(...salida.map(l => l.t))
        if(s.guardadas.length > MAX_GUARDADAS){
            s.guardadas.splice(0, s.guardadas.length - MAX_GUARDADAS)
        }
        ipcRenderer.send('consola:lineas', s.sid, salida)
    }
    s.timer = setInterval(mandar, INTERVALO)
    sesiones.set(s.sid, s)
    olvidarViejas()

    ipcRenderer.send('consola:inicio', s.sid, {
        titulo: d.titulo,
        textos: d.textos,
        carpetaLogs: d.carpetaLogs
    })

    return {
        sid: s.sid,
        agregar(pedazo, origen){
            s.cola.push(...s.analizador.agregar(pedazo, origen))
        },
        fin(codigo){
            s.cola.push(...s.analizador.terminar())
            mandar()
            clearInterval(s.timer)
            s.terminada = true
            ipcRenderer.send('consola:fin', s.sid, { codigo })
            olvidarViejas()
        }
    }
}

/** Texto de una consola (ya sin tokens), para el reporte. */
exports.texto = function(sid){
    return sesiones.get(sid)?.guardadas.join('\n') ?? ''
}

/** Id del servidor o instancia de una consola. */
exports.idDe = function(sid){
    return sesiones.get(sid)?.id ?? null
}

exports.Analizador = Analizador
