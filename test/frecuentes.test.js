/* Lo más jugado (Inicio). */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { modulo } = require('./_entorno')

const Frecuentes = require(modulo('frecuentes'))
const { clave } = require(modulo('misservidores'))

test('más veces primero, empate por lo más reciente, sin datos el orden recibido', () => {
    const uso = {
        a: { veces: 2, ultima: '2026-12-01T10:00:00Z' },
        b: { veces: 5, ultima: '2026-11-01T10:00:00Z' },
        c: { veces: 2, ultima: '2026-12-20T10:00:00Z' }
    }
    const orden = Frecuentes.ordenar(['x', 'a', 'y', 'b', 'c'], k => uso[k])
    assert.deepEqual(orden, ['b', 'c', 'a', 'x', 'y'])
})

test('registrar suma y guarda la fecha, sin tocar lo anterior', () => {
    const antes = { a: { veces: 1, ultima: '2026-01-01' } }
    const despues = Frecuentes.registrar(antes, 'a', '2026-02-02')
    assert.deepEqual(despues.a, { veces: 2, ultima: '2026-02-02' })
    assert.equal(antes.a.veces, 1)
    assert.deepEqual(Frecuentes.registrar(undefined, 'b', 'f').b, { veces: 1, ultima: 'f' })
    assert.deepEqual(Frecuentes.registrar(antes, '', 'f'), antes)
})

test('registrar olvida los más viejos pasado el máximo', () => {
    let uso = {}
    for(let i = 0; i < 205; i++){
        uso = Frecuentes.registrar(uso, 's' + i, '2026-01-01T00:00:' + String(i).padStart(3, '0'))
    }
    assert.equal(Object.keys(uso).length, 200)
    assert.ok(!('s0' in uso) && 's204' in uso)
})

test('conexiones en el registro del juego (texto y XML) con la misma clave que Mis servidores', () => {
    const texto = '[12:00:00] [Render thread/INFO]: Connecting to mc.hypixel.net, 25565\n'
    const xml = '<log4j:Event level="INFO"><log4j:Message><![CDATA[Connecting to 192.168.1.10, 25570]]></log4j:Message></log4j:Event>'
    assert.deepEqual(Frecuentes.conexionesEnLog(texto + xml), ['mc.hypixel.net:25565', '192.168.1.10:25570'])
    assert.deepEqual(Frecuentes.conexionesEnLog('nada que ver'), [])
    assert.equal(clave('mc.hypixel.net:25565'), clave('MC.Hypixel.net'))
})
