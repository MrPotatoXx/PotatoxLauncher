/**
 * Entorno para probar los módulos del launcher con node:test, sin Electron.
 * Reemplaza electron, @electron/remote, la config y helios-core por versiones
 * mínimas en memoria. Se carga con require('./_entorno') antes que el módulo.
 */
const Module = require('module')
const path = require('path')

const config = {
    misServidores: [],
    misServidoresOcultos: [],
    autoConnect: false
}

const configFalsa = {
    getMisServidores: () => config.misServidores,
    setMisServidores: v => { config.misServidores = v },
    getMisServidoresOcultos: () => config.misServidoresOcultos,
    setMisServidoresOcultos: v => { config.misServidoresOcultos = v },
    getAutoConnect: () => config.autoConnect,
    getCommonDirectory: () => path.join(__dirname, '.tmp', 'common'),
    getInstanceDirectory: () => path.join(__dirname, '.tmp', 'instances'),
    getDataDirectory: () => path.join(__dirname, '.tmp'),
    save: () => {}
}

const loggerFalso = { info() {}, warn() {}, error() {}, debug() {} }
const electronFalso = {
    ipcRenderer: { send() {}, on() {}, invoke: async () => null },
    app: { getVersion: () => '0.0.0-test', getPath: () => path.join(__dirname, '.tmp') },
    shell: { openExternal() {}, openPath() {} }
}

const original = Module._load
Module._load = function(pedido, padre, ...resto){
    if(pedido === 'electron' || pedido === '@electron/remote'){
        return electronFalso
    }
    // '@real/configmanager' carga el de verdad (para probar guardar y leer).
    if(pedido === '@real/configmanager'){
        return original.call(this, modulo('configmanager.js'), padre, ...resto)
    }
    if(/(^|[\\/])configmanager(\.js)?$/.test(pedido)){
        return configFalsa
    }
    if(/(^|[\\/])langloader(\.js)?$/.test(pedido)){
        return { queryJS: (id, d) => id + (d ? ' ' + JSON.stringify(d) : ''), query: id => id }
    }
    if(pedido === 'helios-core'){
        const real = original.call(this, pedido, padre, ...resto)
        return { ...real, LoggerUtil: { getLogger: () => loggerFalso } }
    }
    return original.call(this, pedido, padre, ...resto)
}

/** Ruta a un módulo de app/assets/js. */
const modulo = nombre => path.join(__dirname, '..', 'app', 'assets', 'js', nombre)

module.exports = { config, modulo, electronFalso }
