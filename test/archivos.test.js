/* Consola (análisis de logs), options.txt y respaldos de mundos. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs-extra')
const path = require('path')
const { fork } = require('child_process')
const { modulo } = require('./_entorno')

const TMP = path.join(__dirname, '.tmp', 'archivos')

test('consola: niveles, trazas y XML de log4j', () => {
    const { Analizador } = require(modulo('consolajuego'))
    const a = new Analizador()
    const lineas = [
        ...a.agregar('[12:00:00] [Render thread/INFO]: hola\n', 'out'),
        ...a.agregar('[12:00:01] [Render thread/WARN]: cuidado\n', 'out'),
        ...a.agregar('[12:00:02] [main/ERROR]: se rompió\n\tat net.minecraft.Clase.metodo(Clase.java:10)\n', 'out'),
        ...a.agregar('algo suelto por stderr\n', 'err'),
        ...a.agregar('<log4j:Event logger="x" timestamp="1700000000000" level="ERROR" thread="Server thread"><log4j:Message><![CDATA[falló el mundo]]></log4j:Message></log4j:Event>\n', 'out'),
        ...a.terminar()
    ]
    const niveles = lineas.map(l => l.n)
    assert.deepEqual(niveles.slice(0, 4), ['info', 'aviso', 'error', 'error'])
    assert.equal(niveles[4], 'aviso')
    const xml = lineas.find(l => l.t.includes('falló el mundo'))
    assert.ok(xml, 'el evento XML se convierte en una línea')
    assert.equal(xml.n, 'error')
    assert.match(xml.t, /\[Server thread\/ERROR\]: falló el mundo/)
})

test('options.txt: formato de valores', () => {
    const O = require(modulo('opcionesjuego'))
    assert.equal(O.esVerdadero('true'), true)
    assert.equal(O.esVerdadero('false'), false)
    assert.equal(O.sinComillas('"hola"'), 'hola')
    assert.equal(O.conFormato('"viejo"', 'nuevo'), '"nuevo"')
    assert.equal(O.conFormato('viejo', 'nuevo'), 'nuevo')
    assert.ok(O.esTecla('key_key.jump'))
    assert.equal(O.esTecla('fov'), false)
})

function respaldar(origen, destino){
    return new Promise(resolve => {
        const h = fork(modulo('respaldoworker.js'))
        h.on('message', m => {
            h.disconnect()
            resolve(m)
        })
        h.send({ origen, destino })
    })
}

test('respaldo: crea el zip, omite session.lock y nunca sobrescribe', async () => {
    await fs.remove(TMP)
    const mundo = path.join(TMP, 'saves', 'Mundo')
    await fs.outputFile(path.join(mundo, 'level.dat'), 'x')
    await fs.outputFile(path.join(mundo, 'region', 'r.0.0.mca'), 'y')
    await fs.outputFile(path.join(mundo, 'session.lock'), 'l')
    const destino = path.join(TMP, 'respaldos', 'Mundo.zip')

    const r1 = await respaldar(mundo, destino)
    assert.equal(r1.tipo, 'listo')
    const AdmZip = require('adm-zip')
    const nombres = new AdmZip(destino).getEntries().map(e => e.entryName)
    assert.ok(nombres.includes('Mundo/level.dat'))
    assert.ok(!nombres.some(n => n.endsWith('session.lock')))

    const antes = await fs.readFile(destino)
    const r2 = await respaldar(mundo, destino)
    assert.equal(r2.tipo, 'error')
    assert.deepEqual(await fs.readFile(destino), antes)
    assert.ok(!await fs.pathExists(destino + '.parcial'))
})
