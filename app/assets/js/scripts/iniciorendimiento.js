/**
 * Rendimiento (RAM, Java y argumentos) y cambio de cuenta desde la barra lateral.
 * Parte de inicio.js (se carga después de inicioarranque.js, comparte su ámbito global).
 */

/* ---------- Rendimiento: RAM, Java y argumentos (instancias y servidores) ---------- */

function raizRendimiento(grupo){
    return document.querySelector(`[data-rendimiento="${grupo}"]`)
}

/**
 * Java elegido en palabras: "Java 21 (incluido)" o "Java 21 · Corretto". La ruta
 * completa queda en el texto al pasar el mouse.
 */
function textoJava(ruta){
    if(!ruta){
        return tInicio('instJavaNinguno')
    }
    const version = ruta.match(/(?:jdk|jre|java|temurin|corretto|zulu)[-_ ]?(?:1\.)?(\d{1,2})(?=[^\d]|$)/i)?.[1]
        ?? ruta.match(/[\\/](\d{1,2})(?:\.\d+)+[^\\/]*[\\/]bin/i)?.[1]
    const incluido = pathInicio.resolve(ruta).toLowerCase().startsWith(pathInicio.resolve(ConfigManager.getDataDirectory()).toLowerCase())
    const marca = /corretto/i.test(ruta) ? 'Amazon Corretto' : /temurin|adoptium/i.test(ruta) ? 'Eclipse Temurin' : /zulu/i.test(ruta) ? 'Zulu' : /graalvm/i.test(ruta) ? 'GraalVM' : null
    const nombre = version ? `Java ${version}` : 'Java'
    if(incluido){
        return tInicio('javaIncluido', { java: nombre })
    }
    return marca ? `${nombre} · ${marca}` : `${nombre} · ${pathInicio.basename(pathInicio.dirname(pathInicio.dirname(ruta)))}`
}

/** RAM recomendada por el admin para un servidor (en GB), si la puso. */
function ramRecomendadaServidor(id){
    const mb = distroInicio?.getServerById(id)?.rawServer.javaOptions?.ram?.recommended
    return mb ? Math.round(mb / 1024 * 2) / 2 : null
}

function pintarRendimiento(grupo, id){
    const raiz = raizRendimiento(grupo)
    if(raiz == null || id == null){
        return
    }
    const q = rol => raiz.querySelector(`[data-rol="${rol}"]`)
    const total = require('os').totalmem() / GB
    const rango = q('ram')
    rango.max = Math.max(2, Math.floor(total - 1))
    rango.value = ramAGb(ConfigManager.getMaxRAM(id))
    q('ramValor').textContent = `${rango.value} GB`
    q('ramTotal').textContent = tInicio('instMemoriaTotal', { total: total.toFixed(1) })
    const recomendada = grupo === 'servidor' ? ramRecomendadaServidor(id) : null
    q('ramRecomendada').hidden = recomendada == null
    if(recomendada != null){
        q('ramRecomendada').textContent = tInicio('ramRecomendada', { gb: recomendada })
    }
    const java = ConfigManager.getJavaExecutable(id)
    q('java').textContent = textoJava(java)
    q('java').title = java ?? ''
    q('jvm').value = ConfigManager.getJVMOptions(id).join(' ')
    q('jvmGuardado').hidden = true
}

/**
 * Conecta los controles de una pestaña Rendimiento. Todo se guarda con el id
 * que devuelve idActual (la instancia o el servidor abierto).
 */
function montarRendimiento(grupo, idActual){
    const raiz = raizRendimiento(grupo)
    if(raiz == null){
        return
    }
    const q = rol => raiz.querySelector(`[data-rol="${rol}"]`)
    q('ram').addEventListener('input', e => {
        q('ramValor').textContent = `${e.target.value} GB`
    })
    q('ram').addEventListener('change', e => {
        const valor = gbATexto(parseFloat(e.target.value))
        ConfigManager.setMaxRAM(idActual(), valor)
        ConfigManager.setMinRAM(idActual(), valor)
        ConfigManager.save()
    })
    raiz.querySelector('[data-accion="java"]').addEventListener('click', async () => {
        const res = await remote.dialog.showOpenDialog(remote.getCurrentWindow(), {
            title: tInicio('instElegirJava'),
            properties: ['openFile'],
            filters: process.platform === 'win32' ? [{ name: 'Java', extensions: ['exe'] }] : []
        })
        if(!res.canceled && res.filePaths.length > 0){
            ConfigManager.setJavaExecutable(idActual(), res.filePaths[0])
            ConfigManager.save()
            pintarRendimiento(grupo, idActual())
        }
    })
    raiz.querySelector('[data-accion="javaAuto"]').addEventListener('click', () => {
        // Sin Java elegido, al jugar se busca o se baja el que pida esa versión.
        ConfigManager.setJavaExecutable(idActual(), null)
        ConfigManager.save()
        pintarRendimiento(grupo, idActual())
    })
    raiz.querySelector('[data-accion="jvmGuardar"]').addEventListener('click', () => {
        const args = q('jvm').value.split(/\s+/).filter(Boolean)
        ConfigManager.setJVMOptions(idActual(), args)
        ConfigManager.save()
        q('jvmGuardado').hidden = false
    })
    raiz.querySelector('[data-accion="jvmDefecto"]').addEventListener('click', () => {
        ConfigManager.setJVMOptions(idActual(), [...JVM_DEFECTO])
        ConfigManager.save()
        q('jvm').value = JVM_DEFECTO.join(' ')
        q('jvmGuardado').hidden = false
    })
    q('jvm').addEventListener('input', () => {
        q('jvmGuardado').hidden = true
    })
}

// Rendimiento de las vistas de instancia y de servidor (antes estaba en la vista de
// instancia; va acá porque montarRendimiento tiene que estar definida al llamarla).
montarRendimiento('instancia', () => instanciaAbierta)
montarRendimiento('servidor', () => servidorVista)

/* ---------- Cambiar de cuenta desde la barra lateral ---------- */

const botonCuentas = document.getElementById('cuentaCambiar')
const menuCuentas = crearMenuFlotante(document.getElementById('menuCuentas'), {
    cerrarAlDesplazar: false,
    alCerrar: () => botonCuentas.setAttribute('aria-expanded', 'false')
})

function abrirMenuCuentas(){
    const actual = ConfigManager.getSelectedAccount()?.uuid
    const items = Object.values(ConfigManager.getAuthAccounts()).map(c => {
        const cara = el('img')
        cara.alt = ''
        cara.src = `https://mc-heads.net/avatar/${c.uuid}/32`
        const contenido = [cara, el('span', null, c.displayName)]
        if(c.uuid === actual){
            contenido.push(el('span', 'itemMenuMarca', '✓'))
        }
        return menuCuentas.item(contenido, () => {
            if(c.uuid !== actual){
                setSelectedAccount(c.uuid)
            }
        }, { rol: 'menuitemradio', marcado: c.uuid === actual })
    })
    menuCuentas.abrir([
        ...items,
        'separador',
        menuCuentas.item(tInicio('agregarCuenta'), async () => {
            await abrirAjustesEn('settingsTabAccount')
            document.getElementById('settingsAddMicrosoftAccount').click()
        }),
        menuCuentas.item(tInicio('administrarCuentas'), () => abrirAjustesEn('settingsTabAccount'))
    ], { origen: botonCuentas })
    botonCuentas.setAttribute('aria-expanded', 'true')
}

botonCuentas.addEventListener('click', e => {
    e.stopPropagation()
    if(menuCuentas.abierto){
        menuCuentas.cerrar()
    } else {
        abrirMenuCuentas()
    }
})
