/**
 * "Mis servidores": los servidores propios del jugador (Hypixel, el de un amigo...).
 *
 * Salen de dos lados:
 *  - el servers.dat de cada instancia propia (la lista Multijugador del juego),
 *    que solo se LEE: el launcher nunca lo escribe;
 *  - los que el jugador agrega a mano en el launcher, guardados en la config.
 *
 * Se juntan por dirección (sin repetir) y cada uno recuerda en qué instancias está.
 * Esconder uno que viene de servers.dat no lo borra del juego: solo deja de verse acá.
 */
const ConfigManager = require('./configmanager')
const { leerLista } = require('./serversdat')

/* ---------- Direcciones ---------- */

/** Clave para no repetir: minúsculas y sin el puerto por defecto. */
function clave(direccion){
    return String(direccion).trim().toLowerCase().replace(/\.$/, '').replace(/:25565$/, '')
}

/** Dirección válida para escribir a mano: host o host:puerto, sin espacios ni rarezas. */
function direccionValida(direccion){
    const d = String(direccion ?? '').trim()
    const m = /^(\[[0-9a-fA-F:]+\]|[A-Za-z0-9.-]+)(?::(\d{1,5}))?$/.exec(d)
    if(!m || d.length > 255){
        return false
    }
    return m[2] == null || (Number(m[2]) >= 1 && Number(m[2]) <= 65535)
}

/* ---------- Lista combinada ---------- */

/**
 * @param {Array<{id: string, nombre: string, carpeta: string}>} instancias Instancias propias,
 *   la más jugada recién primero (esa es la que se usa para jugar).
 * @param {Set<string>} excluir Claves de direcciones que ya son servidores de Potatox.
 */
exports.listar = async function(instancias, excluir = new Set()){
    const porClave = new Map()
    const ocultos = new Set(ConfigManager.getMisServidoresOcultos())
    const agregar = (s, inst, manual) => {
        const k = clave(s.direccion)
        if(!k || excluir.has(k) || ocultos.has(k)){
            return
        }
        let e = porClave.get(k)
        if(e == null){
            e = { clave: k, nombre: s.nombre, direccion: s.direccion, icono: s.icono ?? null, instancias: [], manual: false }
            porClave.set(k, e)
        }
        e.icono = e.icono ?? s.icono ?? null
        e.manual = e.manual || manual
        if(inst != null && !e.instancias.some(i => i.id === inst.id)){
            e.instancias.push({ id: inst.id, nombre: inst.nombre })
        }
    }
    // Primero los agregados a mano: su instancia elegida va primera.
    for(const m of ConfigManager.getMisServidores()){
        const inst = instancias.find(i => i.id === m.instancia)
        agregar(m, inst ?? null, true)
    }
    const listas = await Promise.all(instancias.map(i => leerLista(i.carpeta)))
    instancias.forEach((inst, n) => {
        for(const s of listas[n]){
            agregar(s, inst, false)
        }
    })
    return [...porClave.values()]
}

/** Agrega uno a mano (no toca servers.dat). */
exports.agregar = function({ nombre, direccion, instancia }){
    if(!direccionValida(direccion)){
        throw new Error('Dirección inválida')
    }
    const k = clave(direccion)
    const lista = ConfigManager.getMisServidores().filter(s => clave(s.direccion) !== k)
    lista.push({ nombre: String(nombre ?? '').trim().slice(0, 80) || direccion.trim(), direccion: direccion.trim(), instancia })
    ConfigManager.setMisServidores(lista)
    // Si estaba escondido, vuelve a verse.
    ConfigManager.setMisServidoresOcultos(ConfigManager.getMisServidoresOcultos().filter(x => x !== k))
    ConfigManager.save()
}

/**
 * Lo saca de la lista del launcher: si era agregado a mano se borra de la config;
 * si viene de servers.dat solo se esconde (sigue en el juego).
 */
exports.quitar = function(k){
    ConfigManager.setMisServidores(ConfigManager.getMisServidores().filter(s => clave(s.direccion) !== k))
    const ocultos = new Set(ConfigManager.getMisServidoresOcultos())
    ocultos.add(k)
    ConfigManager.setMisServidoresOcultos([...ocultos])
    ConfigManager.save()
}

exports.clave = clave
exports.direccionValida = direccionValida
