/* Escapes, rutas de .mrpack y dominios de descarga. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('path')
const { modulo } = require('./_entorno')

const { escapar } = require(modulo('html'))

test('escapar deja el texto inofensivo', () => {
    assert.equal(escapar('<img src=x onerror="alert(1)">'), '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;')
    assert.equal(escapar('a & b \' c'), 'a &amp; b &#39; c')
    assert.equal(escapar(null), '')
    assert.equal(escapar(42), '42')
})

test('rutaSegura no deja salir de la carpeta de la instancia', () => {
    const { rutaSegura } = require(modulo('mrpack'))
    const base = path.resolve('/tmp/instancia')
    assert.equal(rutaSegura(base, 'mods/a.jar'), path.join(base, 'mods', 'a.jar'))
    assert.equal(rutaSegura(base, '../fuera.txt'), null)
    assert.equal(rutaSegura(base, 'mods/../../fuera.txt'), null)
    assert.equal(rutaSegura(base, '/etc/passwd'), null)
    assert.equal(rutaSegura(base, 'C:\\Windows\\x.dll'), null)
    assert.equal(rutaSegura(base, ''), null)
    assert.equal(rutaSegura(base, null), null)
})

test('solo se baja desde los dominios del formato .mrpack', () => {
    const { urlPermitida } = require(modulo('modrinth'))
    assert.ok(urlPermitida('https://cdn.modrinth.com/data/x/versions/y/mod.jar'))
    assert.ok(urlPermitida('https://github.com/a/b/releases/download/v1/mod.jar'))
    assert.equal(urlPermitida('http://cdn.modrinth.com/mod.jar'), false)
    assert.equal(urlPermitida('https://cdn.modrinth.com.evil.example/mod.jar'), false)
    assert.equal(urlPermitida('https://evil.example/mod.jar'), false)
    assert.equal(urlPermitida('file:///C:/x.jar'), false)
    assert.equal(urlPermitida('no es url'), false)
})

test('bajar exige hash', async () => {
    const { bajar } = require(modulo('modrinth'))
    await assert.rejects(bajar({ url: 'https://cdn.modrinth.com/x.jar', filename: 'x.jar', hashes: {} }, '/tmp/x.jar'), /hash/)
    await assert.rejects(bajar({ url: 'https://evil.example/x.jar', filename: 'x.jar', hashes: { sha1: 'a'.repeat(40) } }, '/tmp/x.jar'), /no permitido/)
})
