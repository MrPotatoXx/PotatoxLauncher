/**
 * Ofrecer traer teclas y ajustes la primera vez que se juega un servidor o instancia.
 * Parte de landing.js (se carga después de landingpreparar.js, comparte su ámbito global).
 */

/**
 * Destino de la importación de ajustes para una instancia propia.
 */
function objetivoImportInstancia(inst){
    return {
        id: inst.id,
        name: inst.nombre,
        mcVersion: inst.mc,
        loader: inst.loader,
        modFiles: [],
        instanceDir: Instancias.carpeta(inst.id),
        excludeDirs: [ConfigManager.getInstanceDirectory()]
    }
}

/**
 * Servidores e instancias de este launcher que ya tienen ajustes (options.txt),
 * para ofrecerlos como origen. El destino queda afuera.
 */
async function fuentesPropiasImport(target){
    const fs = require('fs-extra')
    const MinecraftImport = require('./assets/js/minecraftimport')
    const raiz = ConfigManager.getInstanceDirectory()
    let carpetas = []
    try {
        carpetas = await fs.readdir(raiz)
    } catch(_err) {
        return []
    }
    const distro = DistroAPI.distribution
    const fuentes = []
    for(const id of carpetas){
        const dir = path.join(raiz, id)
        if(path.resolve(dir).toLowerCase() === path.resolve(target.instanceDir).toLowerCase()){
            continue
        }
        let nombre = null
        let mcVersion = null
        let loader = null
        if(Instancias.esLocal(id)){
            const inst = Instancias.obtener(id)
            if(inst == null){
                continue
            }
            nombre = inst.nombre
            mcVersion = inst.mc
            loader = inst.loader
        } else {
            const serv = distro?.getServerById?.(id)
            if(serv == null){
                continue
            }
            nombre = serv.rawServer.name
            mcVersion = serv.rawServer.minecraftVersion
        }
        let mtime
        try {
            mtime = (await fs.stat(path.join(dir, 'options.txt'))).mtime
        } catch(_err) {
            continue
        }
        const info = await MinecraftImport.inspectSource(dir)
        fuentes.push({ launcher: 'potatox', name: nombre, dir, mcVersion, loader, lastPlayed: mtime, found: info.found, dataVersion: info.dataVersion, versionMatch: mcVersion === target.mcVersion })
    }
    // Primero las de la misma versión, después la jugada más reciente.
    fuentes.sort((a, b) => (b.versionMatch - a.versionMatch) || (b.lastPlayed - a.lastPlayed))
    return fuentes
}

/**
 * La primera vez que se juega un servidor o una instancia (todavía sin options.txt),
 * pregunta si se quieren traer las teclas y ajustes desde otra instancia de este
 * launcher, desde otro launcher (oficial, CurseForge, Prism...) o desde una carpeta.
 * Se pregunta una vez por cada servidor o instancia.
 *
 * @param {Object} target De getMinecraftImportTarget (servidores) u objetivoImportInstancia.
 * @param {string} id El id del servidor o la instancia.
 */
async function ofrecerImportarAjustes(target, id) {
    const fs = require('fs-extra')
    const MinecraftImport = require('./assets/js/minecraftimport')
    const q = (key, placeHolders) => Lang.queryJS(`settings.minecraftImport.${key}`, placeHolders)

    if(ConfigManager.getImportOfrecido(id)) {
        return
    }
    if(await fs.pathExists(path.join(target.instanceDir, 'options.txt'))) {
        return
    }
    let fuentes = []
    try {
        const [propias, externas] = await Promise.all([
            fuentesPropiasImport(target),
            MinecraftImport.detectSources(target).catch(err => {
                loggerLanding.warn('Could not look for Minecraft installations.', err)
                return []
            })
        ])
        fuentes = [...propias, ...externas.filter(s => s.found.options)]
    } catch(err) {
        loggerLanding.warn('Could not list import sources.', err)
    }
    // El perfil base del launcher va primero y recomendado.
    if(ConfigManager.getPerfilBaseOfrecer()){
        try {
            const PerfilBase = require('./assets/js/perfilbase')
            const estado = await PerfilBase.estado()
            if(estado != null){
                fuentes.unshift({ launcher: 'perfilbase', name: null, dir: PerfilBase.dir(), mcVersion: estado.mc, found: { options: true }, esPerfilBase: true, recommended: true })
            }
        } catch(err) {
            loggerLanding.warn('Could not read the base profile.', err)
        }
    }
    fuentes = fuentes.slice(0, 6)

    ConfigManager.setImportOfrecido(id)
    ConfigManager.save()

    // Sin nada detectado igual se ofrece elegir una carpeta.
    let elegida = fuentes[0] ?? null
    const pintarLista = () => {
        const filas = fuentes.map((s, i) => {
            const meta = []
            if(s.mcVersion) meta.push(HtmlSeguro.escapar(s.mcVersion))
            if(s.loader && s.loader !== 'vanilla') meta.push(HtmlSeguro.escapar(q(`loaders.${s.loader}`)))
            if(s.lastPlayed) meta.push(q('lastPlayed', { ago: formatImportAgo(new Date(s.lastPlayed)) }))
            return `<button class="settingsImportSourceOption" data-fuente="${i}"${s === elegida ? ' selected' : ''}>`
                + `<span class="settingsImportSourceName">${HtmlSeguro.escapar(importSourceTitle(s))}`
                + (s.recommended ? ` <span class="settingsImportRecommended">${q('recommended')}</span>` : '') + '</span>'
                + `<span class="settingsImportSourceMeta">${meta.join(' · ')}</span></button>`
        })
        filas.push(`<button class="settingsImportSourceOption" data-fuente="otra"><span class="settingsImportSourceName">${q('primerInicioOtraCarpeta')}</span>`
            + `<span class="settingsImportSourceMeta">${q('primerInicioOtraCarpetaDesc')}</span></button>`)
        return `<div class="importPrimerInicio">${filas.join('')}</div>`
    }

    const decision = await new Promise(resolve => {
        const montar = () => {
            setOverlayContent(q('primerInicioTitulo'),
                `${q('primerInicioDesc', { server: HtmlSeguro.escapar(target.name) })}${pintarLista()}<span class="importPrimerInicioNota">${q('primerInicioNota')}</span>`,
                q('firstRunImport'), q('primerInicioNo'))
            document.getElementById('overlayAcknowledge').disabled = elegida == null
            for(const b of document.querySelectorAll('.importPrimerInicio [data-fuente]')){
                b.onclick = async () => {
                    if(b.dataset.fuente === 'otra'){
                        const r = await remote.dialog.showOpenDialog(remote.getCurrentWindow(), { properties: ['openDirectory'], title: q('primerInicioOtraCarpeta') })
                        if(r.canceled || r.filePaths.length === 0){
                            return
                        }
                        const dir = r.filePaths[0]
                        const info = await MinecraftImport.inspectSource(dir)
                        if(!info.exists || !info.found.options){
                            document.querySelector('.importPrimerInicioNota').innerHTML = q('nothingFound')
                            return
                        }
                        const propia = { launcher: 'custom', name: path.basename(dir), dir, found: info.found, dataVersion: info.dataVersion }
                        fuentes = [propia, ...fuentes.filter(f => f.dir !== dir)].slice(0, 6)
                        elegida = propia
                    } else {
                        elegida = fuentes[Number(b.dataset.fuente)]
                    }
                    montar()
                }
            }
        }
        montar()
        setOverlayHandler(() => {
            toggleOverlay(false)
            resolve(elegida)
        })
        setDismissHandler(() => {
            toggleOverlay(false)
            resolve(null)
        })
        toggleOverlay(true, true)
    })
    document.getElementById('overlayAcknowledge').disabled = false
    setOverlayHandler(null)
    setDismissHandler(null)
    if(decision == null) {
        loggerLanding.info('Minecraft settings import declined.')
        return
    }

    try {
        setLaunchDetails(q('importing'))
        const sourceTitle = importSourceTitle(decision)
        let resumen
        if(decision.esPerfilBase) {
            await require('./assets/js/perfilbase').aplicar(target.instanceDir)
            resumen = `${q('summaryFrom', { source: HtmlSeguro.escapar(sourceTitle) })}<br>${q('summaryTo', { server: HtmlSeguro.escapar(target.name) })}`
        } else {
            const selection = {}
            for(const item of MinecraftImport.ITEMS) {
                selection[item.key] = item.defaultOn && decision.found[item.key]
            }
            const results = await MinecraftImport.importSettings(decision.dir, target.instanceDir, selection)
            resumen = buildMinecraftImportSummary(results, sourceTitle, target.name)
        }
        await new Promise(resolve => {
            setOverlayContent(q('summaryTitle'), resumen, q('continueButton'))
            setOverlayHandler(() => {
                toggleOverlay(false)
                resolve()
            })
            toggleOverlay(true)
        })
        setOverlayHandler(null)
    } catch(err) {
        // Si falla la importación, el juego igual se lanza con los ajustes por defecto.
        loggerLanding.error('Error while importing Minecraft settings.', err)
    }
    setLaunchDetails(Lang.queryJS('landing.dlAsync.preparingToLaunch'))
}

async function offerMinecraftImport(serv) {
    await ofrecerImportarAjustes(await getMinecraftImportTarget(serv), serv.rawServer.id)
}
