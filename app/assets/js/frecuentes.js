/**
 * Lo más jugado, para Inicio: servidores (de Potatox y propios) e instancias.
 * Sin DOM ni configuración: la UI le pasa los datos (se prueba con node:test).
 *
 * "Más jugado" = más veces jugado; empate, lo más reciente; sin datos, el orden
 * en que vienen (así, al principio, se ven los últimos usados o los de Potatox).
 */

/** Servidores recordados como máximo (se olvidan los usados hace más tiempo). */
const MAX_RECORDADOS = 200

/**
 * @template T
 * @param {T[]} candidatos En el orden que se usa cuando no hay datos.
 * @param {(c: T) => ({veces?: number, ultima?: string|null}|undefined)} usoDe
 * @returns {T[]} Una copia ordenada.
 */
exports.ordenar = function(candidatos, usoDe){
    return candidatos
        .map((c, i) => ({ c, i, u: usoDe(c) ?? {} }))
        .sort((a, b) => (b.u.veces ?? 0) - (a.u.veces ?? 0)
            || String(b.u.ultima ?? '').localeCompare(String(a.u.ultima ?? ''))
            || a.i - b.i)
        .map(x => x.c)
}

/**
 * Suma una vez jugado a un servidor.
 *
 * @param {Object<string, {veces: number, ultima: string}>} uso Lo guardado hasta ahora (no se modifica).
 * @param {string} clave La dirección normalizada (MisServidores.clave).
 * @returns {Object<string, {veces: number, ultima: string}>} El uso nuevo.
 */
exports.registrar = function(uso, clave, fecha = new Date().toISOString()){
    if(!clave){
        return uso ?? {}
    }
    const nuevo = { ...(uso ?? {}) }
    nuevo[clave] = { veces: (nuevo[clave]?.veces ?? 0) + 1, ultima: fecha }
    const claves = Object.keys(nuevo)
    if(claves.length > MAX_RECORDADOS){
        claves.sort((a, b) => String(nuevo[a].ultima ?? '').localeCompare(String(nuevo[b].ultima ?? '')))
        for(const k of claves.slice(0, claves.length - MAX_RECORDADOS)){
            delete nuevo[k]
        }
    }
    return nuevo
}

/**
 * Direcciones a las que el juego se conectó, según su registro ("Connecting to
 * host, puerto": lo escribe Minecraft al entrar a un servidor, también desde el
 * menú Multijugador). Sirve para el registro en texto y en XML de log4j.
 *
 * @param {string} texto Un pedazo de la salida del juego.
 * @returns {string[]} Direcciones "host:puerto".
 */
exports.conexionesEnLog = function(texto){
    return [...String(texto ?? '').matchAll(/Connecting to ([^,\s<\]]+), (\d{1,5})\b/g)].map(m => `${m[1]}:${m[2]}`)
}
