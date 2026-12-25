/* servers.dat, Mis servidores, direcciones y argumentos de conexión. */
const { test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs-extra')
const path = require('path')
const { config, modulo } = require('./_entorno')

const ServersDat = require(modulo('serversdat'))
const MisServidores = require(modulo('misservidores'))
const { resolverDireccion } = require(modulo('serverstatus'))

const TMP = path.join(__dirname, '.tmp', 'servidores')

/** Escribe un servers.dat con la lista dada. */
async function escribirServersDat(carpeta, lista){
    const items = lista.map(s => {
        const m = new Map()
        m.set('name', { tipo: 8, valor: s.name })
        m.set('ip', { tipo: 8, valor: s.ip })
        if(s.icon){
            m.set('icon', { tipo: 8, valor: s.icon })
        }
        return m
    })
    const raiz = { tipo: 10, nombre: '', valor: new Map([['servers', { tipo: 9, valor: { tipo: 10, items } }]]) }
    await fs.outputFile(path.join(carpeta, 'servers.dat'), ServersDat.escribirNbt(raiz))
}

beforeEach(async () => {
    await fs.remove(TMP)
    config.misServidores = []
    config.misServidoresOcultos = []
})

test('NBT: escribir y leer da lo mismo', () => {
    const raiz = { tipo: 10, nombre: '', valor: new Map([['servers', { tipo: 9, valor: { tipo: 10, items: [new Map([['ip', { tipo: 8, valor: 'a.b' }]])] } }]]) }
    const vuelta = ServersDat.leerNbt(ServersDat.escribirNbt(raiz))
    assert.equal(vuelta.valor.get('servers').valor.items[0].get('ip').valor, 'a.b')
})

test('leerLista lee nombre, dirección e icono (solo base64)', async () => {
    const carpeta = path.join(TMP, 'a')
    await escribirServersDat(carpeta, [
        { name: 'Hypixel', ip: 'mc.hypixel.net', icon: 'iVBORw0KGgo=' },
        { name: 'Malo', ip: '1.2.3.4', icon: '"><script>' },
        { name: '', ip: '  ' }
    ])
    const lista = await ServersDat.leerLista(carpeta)
    assert.equal(lista.length, 2)
    assert.deepEqual(lista[0], { nombre: 'Hypixel', direccion: 'mc.hypixel.net', icono: 'data:image/png;base64,iVBORw0KGgo=' })
    assert.equal(lista[1].icono, null)
})

test('leerLista: sin archivo o dañado, lista vacía', async () => {
    assert.deepEqual(await ServersDat.leerLista(path.join(TMP, 'no-existe')), [])
    await fs.outputFile(path.join(TMP, 'roto', 'servers.dat'), Buffer.from([10, 0, 0, 9, 0, 7, 0x73]))
    assert.deepEqual(await ServersDat.leerLista(path.join(TMP, 'roto')), [])
})

test('Mis servidores: junta repetidos, excluye Potatox y respeta escondidos', async () => {
    await escribirServersDat(path.join(TMP, 'a'), [{ name: 'Hypixel', ip: 'mc.hypixel.net' }, { name: 'Potatox', ip: 'mc.potatox.me:25565' }])
    await escribirServersDat(path.join(TMP, 'b'), [{ name: 'hyp', ip: 'MC.HYPIXEL.NET:25565' }, { name: 'Amigo', ip: '10.0.0.5:25570' }])
    const instancias = [{ id: 'a', nombre: 'A', carpeta: path.join(TMP, 'a') }, { id: 'b', nombre: 'B', carpeta: path.join(TMP, 'b') }]
    let lista = await MisServidores.listar(instancias, new Set(['mc.potatox.me']))
    assert.deepEqual(lista.map(s => s.clave), ['mc.hypixel.net', '10.0.0.5:25570'])
    assert.deepEqual(lista[0].instancias.map(i => i.id), ['a', 'b'])

    MisServidores.quitar('10.0.0.5:25570')
    lista = await MisServidores.listar(instancias, new Set())
    assert.ok(!lista.some(s => s.clave === '10.0.0.5:25570'))
    // Quitar no toca servers.dat.
    assert.equal((await ServersDat.leerLista(path.join(TMP, 'b'))).length, 2)
})

test('Mis servidores: agregado a mano va primero con su instancia', async () => {
    await escribirServersDat(path.join(TMP, 'a'), [{ name: 'Hypixel', ip: 'mc.hypixel.net' }])
    const instancias = [{ id: 'a', nombre: 'A', carpeta: path.join(TMP, 'a') }, { id: 'b', nombre: 'B', carpeta: path.join(TMP, 'b') }]
    MisServidores.agregar({ nombre: 'Mi Hypixel', direccion: 'mc.hypixel.net', instancia: 'b' })
    const [s] = await MisServidores.listar(instancias, new Set())
    assert.equal(s.nombre, 'Mi Hypixel')
    assert.deepEqual(s.instancias.map(i => i.id), ['b', 'a'])
    assert.throws(() => MisServidores.agregar({ nombre: 'x', direccion: 'no válida!', instancia: 'a' }))
})

test('direcciones válidas', () => {
    assert.ok(MisServidores.direccionValida('mc.hypixel.net'))
    assert.ok(MisServidores.direccionValida('192.168.1.10:25566'))
    assert.ok(MisServidores.direccionValida('[::1]:25565'))
    assert.equal(MisServidores.direccionValida('host:99999'), false)
    assert.equal(MisServidores.direccionValida('a b'), false)
    assert.equal(MisServidores.direccionValida(''), false)
})

test('resolverDireccion con puerto o IP no consulta DNS', async () => {
    assert.deepEqual(await resolverDireccion('1.2.3.4:25570'), { host: '1.2.3.4', port: 25570 })
    assert.deepEqual(await resolverDireccion('10.0.0.1'), { host: '10.0.0.1', port: 25565 })
    assert.deepEqual(await resolverDireccion('[::1]:25566'), { host: '::1', port: 25566 })
})

test('argumentos para entrar directo a un servidor', () => {
    const PB = require(modulo('processbuilder'))
    const args = (mc, raw) => {
        const a = []
        PB.prototype._processAutoConnectArg.call({ server: { hostname: 'h', port: 25565, rawServer: { minecraftVersion: mc, autoconnect: true, ...raw } } }, a)
        return a
    }
    config.autoConnect = false
    assert.deepEqual(args('26.3', { conectarSiempre: true, direccionJuego: 'mc.hypixel.net' }), ['--quickPlayMultiplayer', 'mc.hypixel.net'])
    assert.deepEqual(args('1.16.5', { conectarSiempre: true, direccionJuego: 'mc.hypixel.net' }), ['--server', 'mc.hypixel.net'])
    assert.deepEqual(args('1.16.5', { conectarSiempre: true, direccionJuego: '1.2.3.4:25566' }), ['--server', '1.2.3.4', '--port', '25566'])
    // Servidor de Potatox con "Conectarse automáticamente" apagado: nada.
    assert.deepEqual(args('1.21.1', {}), [])
    config.autoConnect = true
    assert.deepEqual(args('1.21.1', {}), ['--quickPlayMultiplayer', 'h:25565'])
    config.autoConnect = false
})
