/**
 * Lista de servidores de Minecraft (servers.dat, NBT sin comprimir) de la carpeta
 * de un servidor del launcher. Al jugar, la entrada de ese servidor se deja con la
 * dirección que trae la distribution: si el admin cambia el puerto, la lista del
 * juego no se queda con el viejo.
 */
const fs   = require('fs-extra')
const path = require('path')

/* ---------- NBT mínimo (big endian, todos los tipos) ---------- */

class Lector {
    constructor(buf){
        this.b = buf
        this.i = 0
    }
    u8(){ return this.b.readUInt8(this.i++) }
    i8(){ return this.b.readInt8(this.i++) }
    i16(){ const v = this.b.readInt16BE(this.i); this.i += 2; return v }
    u16(){ const v = this.b.readUInt16BE(this.i); this.i += 2; return v }
    i32(){ const v = this.b.readInt32BE(this.i); this.i += 4; return v }
    i64(){ const v = this.b.readBigInt64BE(this.i); this.i += 8; return v }
    f32(){ const v = this.b.readFloatBE(this.i); this.i += 4; return v }
    f64(){ const v = this.b.readDoubleBE(this.i); this.i += 8; return v }
    str(){ const n = this.u16(); const v = this.b.toString('utf8', this.i, this.i + n); this.i += n; return v }
    payload(tipo){
        switch(tipo){
            case 1: return this.i8()
            case 2: return this.i16()
            case 3: return this.i32()
            case 4: return this.i64()
            case 5: return this.f32()
            case 6: return this.f64()
            case 7: { const n = this.i32(); const v = Buffer.from(this.b.subarray(this.i, this.i + n)); this.i += n; return v }
            case 8: return this.str()
            case 9: {
                const t = this.u8()
                const n = this.i32()
                const items = []
                for(let k = 0; k < n; k++){
                    items.push(this.payload(t))
                }
                return { tipo: t, items }
            }
            case 10: {
                const obj = new Map()
                for(;;){
                    const t = this.u8()
                    if(t === 0){
                        return obj
                    }
                    const nombre = this.str()
                    obj.set(nombre, { tipo: t, valor: this.payload(t) })
                }
            }
            case 11: { const n = this.i32(); const v = []; for(let k = 0; k < n; k++) v.push(this.i32()); return v }
            case 12: { const n = this.i32(); const v = []; for(let k = 0; k < n; k++) v.push(this.i64()); return v }
            default: throw new Error(`Tipo NBT desconocido: ${tipo}`)
        }
    }
}

class Escritor {
    constructor(){
        this.partes = []
    }
    push(buf){ this.partes.push(buf) }
    u8(v){ const b = Buffer.alloc(1); b.writeUInt8(v); this.push(b) }
    i8(v){ const b = Buffer.alloc(1); b.writeInt8(v); this.push(b) }
    i16(v){ const b = Buffer.alloc(2); b.writeInt16BE(v); this.push(b) }
    i32(v){ const b = Buffer.alloc(4); b.writeInt32BE(v); this.push(b) }
    i64(v){ const b = Buffer.alloc(8); b.writeBigInt64BE(v); this.push(b) }
    f32(v){ const b = Buffer.alloc(4); b.writeFloatBE(v); this.push(b) }
    f64(v){ const b = Buffer.alloc(8); b.writeDoubleBE(v); this.push(b) }
    str(v){ const s = Buffer.from(v, 'utf8'); const b = Buffer.alloc(2); b.writeUInt16BE(s.length); this.push(b); this.push(s) }
    payload(tipo, v){
        switch(tipo){
            case 1: return this.i8(v)
            case 2: return this.i16(v)
            case 3: return this.i32(v)
            case 4: return this.i64(v)
            case 5: return this.f32(v)
            case 6: return this.f64(v)
            case 7: this.i32(v.length); return this.push(v)
            case 8: return this.str(v)
            case 9:
                this.u8(v.items.length === 0 && !v.tipo ? 0 : v.tipo)
                this.i32(v.items.length)
                for(const it of v.items){
                    this.payload(v.tipo, it)
                }
                return
            case 10:
                for(const [nombre, { tipo: t, valor }] of v){
                    this.u8(t)
                    this.str(nombre)
                    this.payload(t, valor)
                }
                return this.u8(0)
            case 11: this.i32(v.length); for(const x of v) this.i32(x); return
            case 12: this.i32(v.length); for(const x of v) this.i64(x); return
            default: throw new Error(`Tipo NBT desconocido: ${tipo}`)
        }
    }
    buffer(){ return Buffer.concat(this.partes) }
}

function leerNbt(buf){
    const l = new Lector(buf)
    const tipo = l.u8()
    const nombre = l.str()
    return { tipo, nombre, valor: l.payload(tipo) }
}

function escribirNbt(raiz){
    const e = new Escritor()
    e.u8(raiz.tipo)
    e.str(raiz.nombre)
    e.payload(raiz.tipo, raiz.valor)
    return e.buffer()
}

exports.leerNbt = leerNbt
exports.escribirNbt = escribirNbt

/* ---------- servers.dat ---------- */

function normalizar(dir){
    const d = String(dir ?? '').trim().toLowerCase()
    return d.includes(':') ? d : `${d}:25565`
}

/**
 * Deja la entrada del servidor con la dirección actual.
 *
 * Se cambia la entrada que tenga la dirección anterior conocida (la del último
 * lanzamiento) o, si no se conoce, la que tenga el mismo nombre y el mismo host.
 * Si no hay ninguna, se agrega al principio de la lista.
 *
 * @param {string} carpeta Carpeta de juego del servidor.
 * @param {{nombre: string, direccion: string, anterior?: string|null}} s
 * @returns {Promise<'igual'|'actualizada'|'agregada'>}
 */
exports.asegurarServidor = async function(carpeta, s){
    const archivo = path.join(carpeta, 'servers.dat')
    let raiz
    if(await fs.pathExists(archivo)){
        raiz = leerNbt(await fs.readFile(archivo))
    } else {
        raiz = { tipo: 10, nombre: '', valor: new Map() }
    }
    if(!raiz.valor.has('servers')){
        raiz.valor.set('servers', { tipo: 9, valor: { tipo: 10, items: [] } })
    }
    const lista = raiz.valor.get('servers').valor
    if(lista.items.length === 0){
        lista.tipo = 10
    }
    const actual = normalizar(s.direccion)
    const anterior = s.anterior ? normalizar(s.anterior) : null
    const host = actual.split(':')[0]

    const ipDe = e => e.get('ip')?.valor
    if(lista.items.some(e => normalizar(ipDe(e)) === actual)){
        return 'igual'
    }
    const vieja = lista.items.find(e => anterior != null && normalizar(ipDe(e)) === anterior)
        ?? lista.items.find(e => e.get('name')?.valor === s.nombre && normalizar(ipDe(e)).split(':')[0] === host)

    let resultado
    if(vieja){
        vieja.set('ip', { tipo: 8, valor: s.direccion })
        resultado = 'actualizada'
    } else {
        const nueva = new Map()
        nueva.set('name', { tipo: 8, valor: s.nombre })
        nueva.set('ip', { tipo: 8, valor: s.direccion })
        lista.items.unshift(nueva)
        resultado = 'agregada'
    }
    await fs.ensureDir(carpeta)
    if(await fs.pathExists(archivo)){
        await fs.copy(archivo, archivo + '_old', { overwrite: true })
    }
    await fs.writeFile(archivo, escribirNbt(raiz))
    return resultado
}

/**
 * Lee la lista Multijugador de una carpeta de juego, sin modificarla.
 * Devuelve [] si no existe, es muy grande o está dañada.
 *
 * @param {string} carpeta Carpeta de juego.
 * @returns {Promise<Array<{nombre: string, direccion: string, icono: string|null}>>}
 */
exports.leerLista = async function(carpeta){
    const archivo = path.join(carpeta, 'servers.dat')
    try {
        const st = await fs.stat(archivo)
        if(!st.isFile() || st.size > 4 * 1024 * 1024){
            return []
        }
        const raiz = leerNbt(await fs.readFile(archivo))
        const lista = raiz.valor?.get?.('servers')?.valor?.items ?? []
        const texto = (e, k) => {
            const v = e instanceof Map ? e.get(k)?.valor : null
            return typeof v === 'string' ? v.trim() : ''
        }
        return lista.slice(0, 500)
            .filter(e => texto(e, 'ip'))
            .map(e => {
                const icono = texto(e, 'icon')
                return {
                    nombre: (texto(e, 'name') || texto(e, 'ip')).slice(0, 80),
                    direccion: texto(e, 'ip').slice(0, 255),
                    // Solo un PNG en base64: nunca otra cosa en un src.
                    icono: icono && icono.length < 200000 && /^[A-Za-z0-9+/=\s]+$/.test(icono)
                        ? 'data:image/png;base64,' + icono.replace(/\s/g, '') : null
                }
            })
    } catch(_err) {
        return []
    }
}
