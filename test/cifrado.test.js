/* Tokens cifrados en config.json: la sesión nunca se pierde por el cifrado. */
const { test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs-extra')
const path = require('path')
const { electronFalso } = require('./_entorno')

const CARPETA = path.join(__dirname, '.tmp', 'cifrado')
// config.json va a la carpeta de datos del launcher (app.getPath('userData')).
electronFalso.app.getPath = () => CARPETA
const ARCHIVO = path.join(CARPETA, 'config.json')

/** Cifrado de mentira: reversible y fácil de reconocer. */
function sistema({ disponible = true, rompeCifrar = false, rompeDescifrar = false } = {}){
    electronFalso.ipcRenderer.sendSync = (canal, op, texto) => {
        assert.equal(canal, 'cifrado')
        if(op === 'disponible'){
            return { ok: true, valor: disponible }
        }
        if(op === 'cifrar'){
            return { ok: true, valor: Buffer.from('X' + texto).toString('base64') }
        }
        if(op === 'descifrar'){
            if(rompeDescifrar){
                return { ok: false }
            }
            const t = Buffer.from(texto, 'base64').toString()
            return { ok: true, valor: rompeCifrar ? t + '?' : t.substring(1) }
        }
        return { ok: false }
    }
}

/** ConfigManager nuevo (sin lo que quedó en memoria de otra prueba). */
function cargarConfig(){
    for(const k of Object.keys(require.cache)){
        if(k.endsWith('configmanager.js')){
            delete require.cache[k]
        }
    }
    const CM = require('@real/configmanager')
    CM.load()
    return CM
}

function agregarCuenta(CM){
    CM.addMicrosoftAuthAccount('uuid-1', 'mc-token', 'Jugador', Date.now() + 1e6, 'ms-access', 'ms-refresh', Date.now() + 1e6)
    CM.save()
}

const enArchivo = () => fs.readJsonSync(ARCHIVO).authenticationDatabase['uuid-1']

beforeEach(async () => {
    await fs.remove(CARPETA)
    await fs.ensureDir(CARPETA)
})

test('se guardan cifrados y se leen en texto', () => {
    sistema()
    agregarCuenta(cargarConfig())
    const a = enArchivo()
    assert.match(a.accessToken, /^cifrado:v1:/)
    assert.match(a.microsoft.access_token, /^cifrado:v1:/)
    assert.match(a.microsoft.refresh_token, /^cifrado:v1:/)
    assert.ok(!JSON.stringify(fs.readJsonSync(ARCHIVO)).includes('ms-refresh'))
    assert.equal(a.displayName, 'Jugador')

    const CM = cargarConfig()
    const c = CM.getAuthAccount('uuid-1')
    assert.equal(c.accessToken, 'mc-token')
    assert.equal(c.microsoft.refresh_token, 'ms-refresh')
})

test('migración: un config.json viejo (en texto) pasa a cifrado sin perder nada', () => {
    sistema({ disponible: false })
    agregarCuenta(cargarConfig())
    assert.equal(enArchivo().microsoft.refresh_token, 'ms-refresh')

    sistema()
    const CM = cargarConfig()
    assert.match(enArchivo().microsoft.refresh_token, /^cifrado:v1:/)
    assert.equal(CM.getAuthAccount('uuid-1').microsoft.refresh_token, 'ms-refresh')
})

test('sin cifrado disponible, o si la prueba no da lo mismo, se guarda como antes', () => {
    sistema({ disponible: false })
    agregarCuenta(cargarConfig())
    assert.equal(enArchivo().accessToken, 'mc-token')

    sistema({ rompeCifrar: true })
    agregarCuenta(cargarConfig())
    assert.equal(enArchivo().accessToken, 'mc-token')
})

test('si no se puede descifrar, el valor guardado queda intacto', () => {
    sistema()
    agregarCuenta(cargarConfig())
    const antes = enArchivo()

    sistema({ rompeDescifrar: true })
    const CM = cargarConfig()
    CM.save()
    assert.deepEqual(enArchivo(), antes)
    assert.ok(CM.getAuthAccount('uuid-1'), 'la cuenta sigue en la lista')

    // Cuando vuelve a funcionar, la sesión está igual.
    sistema()
    assert.equal(cargarConfig().getAuthAccount('uuid-1').microsoft.refresh_token, 'ms-refresh')
})

test('config.json dañado: se guarda una copia antes de empezar de nuevo', () => {
    sistema()
    fs.writeFileSync(ARCHIVO, '{"authenticationDatabase": {"roto"')
    cargarConfig()
    const copias = fs.readdirSync(CARPETA).filter(f => f.startsWith('config.json.danado-'))
    assert.equal(copias.length, 1)
    assert.equal(fs.readFileSync(path.join(CARPETA, copias[0]), 'utf8'), '{"authenticationDatabase": {"roto"')
    assert.ok(!fs.existsSync(ARCHIVO + '.tmp'))
})
