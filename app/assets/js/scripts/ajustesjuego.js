/**
 * Editor de los ajustes del juego (options.txt): Video, Controles, Sonido y Otros.
 * Lo usan la pestaña "Ajustes del juego" de cada instancia y servidor, y el perfil
 * base en Ajustes → Minecraft.
 *
 * Solo se muestran las opciones que trae el options.txt de esa carpeta (cada
 * versión escribe las suyas). No se guarda con el juego abierto en esa carpeta y
 * siempre queda options.txt.bak.
 */
const OpcionesJuego = require('./assets/js/opcionesjuego')

const loggerAj = LoggerUtil.getLogger('AjustesJuego')

/** Texto de idioma o null si no existe (para etiquetas de opciones opcionales). */
function tAj(k, p){
    try {
        const v = Lang.queryJS('ajustesJuego.' + k, p)
        return typeof v === 'string' && v !== '' ? v : null
    } catch(_err) {
        return null
    }
}

/* ---------- Catálogo de opciones ---------- */

const pct = v => `${Math.round(v * 100)}%`
const num = v => String(v)

function rango(clave, min, max, paso, texto, conv){
    return { clave, tipo: 'rango', min, max, paso, texto, aUi: conv?.aUi ?? (r => Number(r)), deUi: conv?.deUi ?? ((v, orig) => OpcionesJuego.numeroConFormato(orig, v)) }
}
function lista(clave, opciones){
    return { clave, tipo: 'lista', opciones }
}
function casilla(clave){
    return { clave, tipo: 'casilla' }
}

const FOV = {
    aUi: r => Math.round(Number(r) * 40 + 70),
    deUi: (v, orig) => OpcionesJuego.numeroConFormato(orig ?? '0.0', (v - 70) / 40)
}
const SENSIBILIDAD = {
    aUi: r => Math.round(Number(r) * 200),
    deUi: (v, orig) => OpcionesJuego.numeroConFormato(orig ?? '0.5', v / 200)
}

const CATALOGO = {
    video: [
        rango('renderDistance', 2, 32, 1, v => tAj('chunks', { n: v })),
        rango('simulationDistance', 5, 32, 1, v => tAj('chunks', { n: v })),
        rango('gamma', 0, 1, 0.01, v => v <= 0 ? tAj('brilloModerado') : v >= 1 ? tAj('brilloBrillante') : pct(v)),
        rango('fov', 30, 110, 1, num, FOV),
        rango('maxFps', 10, 260, 10, v => v >= 260 ? tAj('sinLimite') : `${v} FPS`),
        rango('entityDistanceScaling', 0.5, 5, 0.25, pct),
        lista('graphicsMode', [['0', 'graficosRapidos'], ['1', 'graficosDetallados'], ['2', 'graficosFabulosos']]),
        // Desde la 1.21.11 / 26.x: un preset y opciones sueltas.
        lista('graphicsPreset', [['fast', 'graficosRapidos'], ['fancy', 'graficosDetallados'], ['fabulous', 'graficosFabulosos'], ['custom', 'personalizado']]),
        casilla('cutoutLeaves'),
        casilla('improvedTransparency'),
        rango('weatherRadius', 3, 10, 1, v => tAj('chunks', { n: v })),
        casilla('vignette'),
        casilla('fancyGraphics'),
        lista('renderClouds', [['true', 'nubesDetalladas'], ['fast', 'nubesRapidas'], ['false', 'no']]),
        lista('particles', [['0', 'particulasTodas'], ['1', 'particulasReducidas'], ['2', 'particulasMinimas']]),
        lista('guiScale', [['0', 'automatico'], ['1', '=1'], ['2', '=2'], ['3', '=3'], ['4', '=4'], ['5', '=5'], ['6', '=6']]),
        casilla('ao'),
        rango('mipmapLevels', 0, 4, 1, num),
        rango('biomeBlendRadius', 0, 7, 1, v => `${v * 2 + 1}×${v * 2 + 1}`),
        rango('fovEffectScale', 0, 1, 0.01, pct),
        rango('screenEffectScale', 0, 1, 0.01, pct),
        rango('darknessEffectScale', 0, 1, 0.01, pct),
        casilla('fullscreen'),
        casilla('exclusiveFullscreen'),
        casilla('enableVsync'),
        casilla('bobView'),
        casilla('entityShadows')
    ],
    sonido: [
        // Los soundCategory_* se agregan solos (cada versión tiene los suyos).
        casilla('showSubtitles'),
        casilla('directionalAudio')
    ],
    otros: [
        lista('lang', [['es_cl', '=Español (Chile)'], ['es_mx', '=Español (México)'], ['es_ar', '=Español (Argentina)'], ['es_es', '=Español (España)'], ['en_us', '=English (US)'], ['pt_br', '=Português (Brasil)']]),
        casilla('autoJump'),
        casilla('toggleCrouch'),
        casilla('toggleSprint'),
        lista('chatVisibility', [['0', 'chatVisible'], ['1', 'chatComandos'], ['2', 'chatOculto']]),
        rango('chatScale', 0, 1, 0.01, pct),
        rango('chatOpacity', 0, 1, 0.01, pct),
        lista('narrator', [['0', 'no'], ['1', 'narradorTodo'], ['2', 'narradorChat'], ['3', 'narradorSistema']]),
        casilla('pauseOnLostFocus'),
        casilla('advancedItemTooltips'),
        casilla('hideLightningFlashes'),
        casilla('darkMojangStudiosBackground')
    ],
    controles: [
        rango('mouseSensitivity', 0, 200, 1, v => `${v}%`, SENSIBILIDAD),
        casilla('invertYMouse'),
        casilla('invertXMouse'),
        casilla('rawMouseInput')
    ]
}

const GRUPOS_TECLAS = [
    ['movimiento', ['forward', 'back', 'left', 'right', 'jump', 'sneak', 'sprint']],
    ['juego', ['inventory', 'drop', 'attack', 'use', 'pickItem', 'swapOffhand', 'chat', 'command', 'playerlist', 'socialInteractions', 'advancements', 'quickActions', 'friends']],
    ['barra', ['hotbar.1', 'hotbar.2', 'hotbar.3', 'hotbar.4', 'hotbar.5', 'hotbar.6', 'hotbar.7', 'hotbar.8', 'hotbar.9', 'saveToolbarActivator', 'loadToolbarActivator']],
    ['vista', ['screenshot', 'togglePerspective', 'smoothCamera', 'fullscreen', 'spectatorOutlines', 'spectatorHotbar', 'toggleGui']]
]
const VANILLA = new Set(GRUPOS_TECLAS.flatMap(([, ids]) => ids.map(i => 'key.' + i)))
// Las de depuración (F3 + tecla) son de Minecraft, no de un mod.
const esDepuracion = id => id.startsWith('key.debug.')
const humanizar = s => {
    const t = s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[._]/g, ' ').trim().toLowerCase()
    return t.charAt(0).toUpperCase() + t.slice(1)
}

/* ---------- Teclas: nombres y captura ---------- */

const NOMBRES_TECLA = {
    'key.keyboard.unknown': '—', 'key.keyboard.space': 'Espacio', 'key.keyboard.left.shift': 'Shift izq.', 'key.keyboard.right.shift': 'Shift der.',
    'key.keyboard.left.control': 'Ctrl izq.', 'key.keyboard.right.control': 'Ctrl der.', 'key.keyboard.left.alt': 'Alt izq.', 'key.keyboard.right.alt': 'Alt der.',
    'key.keyboard.left.win': 'Win izq.', 'key.keyboard.right.win': 'Win der.', 'key.keyboard.tab': 'Tab', 'key.keyboard.enter': 'Enter', 'key.keyboard.backspace': 'Retroceso',
    'key.keyboard.escape': 'Esc', 'key.keyboard.caps.lock': 'Bloq Mayús', 'key.keyboard.up': '↑', 'key.keyboard.down': '↓', 'key.keyboard.left': '←', 'key.keyboard.right': '→',
    'key.keyboard.page.up': 'Re Pág', 'key.keyboard.page.down': 'Av Pág', 'key.keyboard.insert': 'Insert', 'key.keyboard.delete': 'Supr', 'key.keyboard.home': 'Inicio', 'key.keyboard.end': 'Fin',
    'key.keyboard.grave.accent': '`', 'key.keyboard.minus': '-', 'key.keyboard.equal': '=', 'key.keyboard.left.bracket': '[', 'key.keyboard.right.bracket': ']',
    'key.keyboard.semicolon': ';', 'key.keyboard.apostrophe': '\'', 'key.keyboard.backslash': '\\', 'key.keyboard.comma': ',', 'key.keyboard.period': '.', 'key.keyboard.slash': '/',
    'key.keyboard.print.screen': 'Impr Pant', 'key.keyboard.scroll.lock': 'Bloq Despl', 'key.keyboard.pause': 'Pausa', 'key.keyboard.num.lock': 'Bloq Num', 'key.keyboard.world.2': '<',
    'key.mouse.left': 'Clic izq.', 'key.mouse.right': 'Clic der.', 'key.mouse.middle': 'Clic central'
}

function nombreTecla(t){
    if(NOMBRES_TECLA[t]){
        return t === 'key.keyboard.unknown' ? (tAj('sinTecla') ?? '—') : NOMBRES_TECLA[t]
    }
    let m
    if((m = /^key\.mouse\.(\d+)$/.exec(t))){
        return `${tAj('raton') ?? 'Ratón'} ${m[1]}`
    }
    if((m = /^key\.keyboard\.keypad\.(.+)$/.exec(t))){
        return `Num ${({ add: '+', subtract: '-', multiply: '*', divide: '/', decimal: '.', enter: 'Enter', equal: '=' })[m[1]] ?? m[1]}`
    }
    if((m = /^key\.keyboard\.(.+)$/.exec(t))){
        return m[1].toUpperCase()
    }
    return t
}

const CODIGOS = {
    Space: 'space', ShiftLeft: 'left.shift', ShiftRight: 'right.shift', ControlLeft: 'left.control', ControlRight: 'right.control', AltLeft: 'left.alt', AltRight: 'right.alt',
    MetaLeft: 'left.win', MetaRight: 'right.win', Tab: 'tab', Enter: 'enter', Backspace: 'backspace', CapsLock: 'caps.lock', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
    PageUp: 'page.up', PageDown: 'page.down', Insert: 'insert', Delete: 'delete', Home: 'home', End: 'end', Backquote: 'grave.accent', Minus: 'minus', Equal: 'equal',
    BracketLeft: 'left.bracket', BracketRight: 'right.bracket', Semicolon: 'semicolon', Quote: 'apostrophe', Backslash: 'backslash', Comma: 'comma', Period: 'period', Slash: 'slash',
    PrintScreen: 'print.screen', ScrollLock: 'scroll.lock', Pause: 'pause', NumLock: 'num.lock', IntlBackslash: 'world.2',
    NumpadAdd: 'keypad.add', NumpadSubtract: 'keypad.subtract', NumpadMultiply: 'keypad.multiply', NumpadDivide: 'keypad.divide', NumpadDecimal: 'keypad.decimal', NumpadEnter: 'keypad.enter', NumpadEqual: 'keypad.equal'
}

function teclaDeEvento(e){
    if(CODIGOS[e.code]){
        return 'key.keyboard.' + CODIGOS[e.code]
    }
    let m
    if((m = /^Key([A-Z])$/.exec(e.code))){
        return 'key.keyboard.' + m[1].toLowerCase()
    }
    if((m = /^Digit(\d)$/.exec(e.code))){
        return 'key.keyboard.' + m[1]
    }
    if((m = /^Numpad(\d)$/.exec(e.code))){
        return 'key.keyboard.keypad.' + m[1]
    }
    if((m = /^F(\d{1,2})$/.exec(e.code))){
        return 'key.keyboard.f' + m[1]
    }
    return null
}

function teclaDeRaton(boton){
    return ({ 0: 'key.mouse.left', 1: 'key.mouse.middle', 2: 'key.mouse.right' })[boton] ?? `key.mouse.${boton + 1}`
}

/** "key.xaero_open_map" → { mod: 'Xaero', nombre: 'Open map' } */
function describirTeclaMod(id){
    const sinKey = id.replace(/^key\./, '')
    let mod, resto
    if(sinKey.includes('.')){
        [mod, ...resto] = sinKey.split('.')
        resto = resto.join(' ')
    } else {
        [mod, ...resto] = sinKey.split('_')
        resto = resto.join(' ')
    }
    // "accessories.key.open_screen" → mod Accessories, "Open screen" (sin el "key").
    const nombre = (resto || sinKey).split(/[\s._]+/).filter(p => !/^(key|keys|keybind|keybinds|keybinding|keymapping)$/i.test(p)).join(' ')
    return { mod: humanizar(mod), nombre: humanizar(nombre || resto || sinKey) }
}

/* ---------- Editor ---------- */

/** ¿Hay un juego abierto en esa carpeta? (lo lleva landing.js). */
function juegoAbiertoEn(carpeta){
    return typeof juegoAbiertoEnCarpeta === 'function' && juegoAbiertoEnCarpeta(carpeta)
}

function nodo(tag, clase, texto){
    const e = document.createElement(tag)
    if(clase){
        e.className = clase
    }
    if(texto != null){
        e.textContent = texto
    }
    return e
}

/** Idiomas para buscar los nombres de las teclas en los mods, en orden. */
function idiomasMods(){
    return Lang.idiomaElegido() === 'en_US' ? ['en_us'] : ['es_cl', 'es_es', 'es_mx', 'es_ar', 'en_us']
}

/**
 * @param {HTMLElement} contenedor
 * @param {{carpeta: string, esPerfil?: boolean, jars?: () => Promise<string[]>, alCambiar?: Function}} op
 *        jars: los .jar de mods de esa carpeta, para leer el nombre de cada tecla.
 */
function crearEditorAjustes(contenedor, op){
    const PerfilBase = require('./assets/js/perfilbase')
    const estado = { datos: null, cambios: {}, sub: 'video', capturando: null, busqueda: '', nombres: new Map() }

    contenedor.classList.add('editorAjustes')
    contenedor.replaceChildren()

    const barra = nodo('div', 'ajBarra')
    const subs = nodo('div', 'ajSubs')
    for(const s of ['video', 'controles', 'sonido', 'otros']){
        const b = nodo('button', 'ajSub', tAj('sub.' + s))
        b.type = 'button'
        b.dataset.sub = s
        b.addEventListener('click', () => {
            estado.sub = s
            cancelarCaptura()
            pintar()
        })
        subs.append(b)
    }
    const restablecer = nodo('button', 'botonSecundario ajRestablecer', tAj('restablecer'))
    restablecer.type = 'button'
    restablecer.hidden = true
    barra.append(subs, restablecer)
    // "Usar como perfil base": guarda estos ajustes para las instancias nuevas.
    if(typeof op.alUsarComoBase === 'function'){
        const usarBase = nodo('button', 'botonSecundario ajUsarBase', tAj('usarComoBase'))
        usarBase.type = 'button'
        usarBase.title = tAj('usarComoBaseAyuda')
        usarBase.addEventListener('click', () => op.alUsarComoBase())
        barra.append(usarBase)
    }

    const cuerpo = nodo('div', 'ajCuerpo')
    const aviso = nodo('div', 'ajAviso')
    aviso.hidden = true
    const pie = nodo('div', 'ajPie')
    const pendientes = nodo('span', 'ajPendientes')
    const descartar = nodo('button', 'botonSecundario', tAj('descartar'))
    descartar.type = 'button'
    const guardar = nodo('button', 'botonPrincipal', tAj('guardar'))
    guardar.type = 'button'
    pie.append(pendientes, descartar, guardar)
    contenedor.append(barra, cuerpo, aviso, pie)

    const valor = k => Object.prototype.hasOwnProperty.call(estado.cambios, k) ? estado.cambios[k] : estado.datos.valores[k]
    const original = k => estado.datos.valores[k]
    const cambiar = (k, v) => {
        if(v === original(k)){
            delete estado.cambios[k]
        } else {
            estado.cambios[k] = v
        }
        pintarPie()
    }

    function pintarPie(){
        const n = Object.keys(estado.cambios).length
        pie.hidden = estado.datos == null
        pendientes.textContent = n === 0 ? tAj('sinCambios') : tAj('cambios', { n })
        descartar.disabled = n === 0
        guardar.disabled = n === 0
        pie.classList.toggle('conCambios', n > 0)
    }

    /* --- controles de cada tipo --- */

    function etiqueta(desc){
        if(desc.clave.startsWith('soundCategory_')){
            const sonido = desc.clave.slice('soundCategory_'.length)
            return tAj('sonido.' + sonido) ?? sonido
        }
        return tAj('op.' + desc.clave) ?? desc.clave
    }

    function campoRango(desc){
        const caja = nodo('label', 'ajCampo')
        const cabeza = nodo('span', 'ajCampoCabeza', etiqueta(desc))
        const val = nodo('span', 'ajValor')
        cabeza.append(val)
        const input = document.createElement('input')
        input.type = 'range'
        input.min = desc.min
        input.max = desc.max
        input.step = desc.paso
        const ui = desc.aUi(valor(desc.clave))
        input.value = ui
        const mostrar = v => {
            val.textContent = desc.texto(v) ?? String(v)
        }
        mostrar(Number(input.value))
        input.addEventListener('input', () => {
            const v = Number(input.value)
            mostrar(v)
            // Sin mover: se deja el valor original tal cual (sin redondeos).
            cambiar(desc.clave, desc.aUi(original(desc.clave)) === v ? original(desc.clave) : desc.deUi(v, original(desc.clave)))
        })
        caja.append(cabeza, input)
        return caja
    }

    function campoLista(desc){
        const caja = nodo('label', 'ajCampo')
        caja.append(nodo('span', 'ajCampoCabeza', etiqueta(desc)))
        const sel = document.createElement('select')
        const actual = OpcionesJuego.sinComillas(valor(desc.clave))
        const opciones = [...desc.opciones]
        if(!opciones.some(([v]) => v === actual)){
            opciones.push([actual, '=' + actual])
        }
        for(const [v, k] of opciones){
            sel.append(Object.assign(document.createElement('option'), { value: v, textContent: k.startsWith('=') ? k.slice(1) : (tAj(k) ?? v) }))
        }
        sel.value = actual
        sel.addEventListener('change', () => cambiar(desc.clave, OpcionesJuego.conFormato(original(desc.clave), sel.value)))
        caja.append(sel)
        return caja
    }

    function campoCasilla(desc){
        const caja = nodo('label', 'ajCasilla')
        caja.append(nodo('span', null, etiqueta(desc)))
        const input = document.createElement('input')
        input.type = 'checkbox'
        input.className = 'ajInterruptor'
        input.checked = OpcionesJuego.esVerdadero(valor(desc.clave))
        input.addEventListener('change', () => cambiar(desc.clave, OpcionesJuego.conFormato(original(desc.clave), input.checked ? 'true' : 'false')))
        caja.append(input)
        return caja
    }

    function campo(desc){
        if(!(desc.clave in estado.datos.valores)){
            return null
        }
        const crudo = OpcionesJuego.sinComillas(original(desc.clave))
        if(desc.tipo === 'casilla'){
            return /^(true|false)$/.test(crudo) ? campoCasilla(desc) : null
        }
        if(desc.tipo === 'rango'){
            return isNaN(Number(crudo)) ? null : campoRango(desc)
        }
        return campoLista(desc)
    }

    function grilla(descs){
        const g = nodo('div', 'ajGrilla')
        g.append(...descs.map(campo).filter(Boolean))
        return g.childElementCount > 0 ? g : null
    }

    /* --- teclas --- */

    function teclasActuales(){
        return estado.datos.orden.filter(OpcionesJuego.esTecla).map(k => ({ clave: k, id: k.slice(4), ...OpcionesJuego.teclaDe(valor(k)) }))
    }

    function pintarControles(){
        const g = grilla(CATALOGO.controles)
        const fila = nodo('div', 'ajFilaControles')
        const buscar = document.createElement('input')
        buscar.type = 'search'
        buscar.className = 'ajBuscar'
        buscar.placeholder = tAj('buscarTecla')
        buscar.value = estado.busqueda
        buscar.addEventListener('input', () => {
            estado.busqueda = buscar.value
            filtrar()
        })
        fila.append(buscar)
        if(g){
            fila.append(g)
        }
        cuerpo.append(fila)

        const modernas = OpcionesJuego.teclasModernas(estado.datos.valores)
        if(!modernas){
            cuerpo.append(nodo('p', 'textoSuave', tAj('teclasAntiguas')))
        }
        const teclas = teclasActuales()
        const usadas = new Map()
        for(const t of teclas){
            // Las de depuración van con F3 (F3 + S…) y la barra de espectador solo
            // funciona en ese modo: no chocan con las normales.
            if(t.tecla !== 'key.keyboard.unknown' && /^key\./.test(t.tecla) && !esDepuracion(t.id) && t.id !== 'key.spectatorHotbar'){
                usadas.set(t.tecla, [...(usadas.get(t.tecla) ?? []), t])
            }
        }
        const repetidas = [...usadas.values()].filter(l => l.length > 1)
        const repetida = t => (usadas.get(t.tecla)?.length ?? 0) > 1

        const nombreAccion = t => {
            if(VANILLA.has(t.id)){
                const sub = t.id.slice(4)
                const m = /^hotbar\.(\d)$/.exec(sub)
                return m ? tAj('ranura', { n: m[1] }) : (tAj('tecla.' + sub) ?? sub)
            }
            if(esDepuracion(t.id)){
                return tAj('tecla.debug.' + t.id.slice(10)) ?? humanizar(t.id.slice(10))
            }
            return estado.nombres.get(t.id)?.nombre ?? describirTeclaMod(t.id).nombre
        }
        const modDe = t => estado.nombres.get(t.id)?.mod ?? describirTeclaMod(t.id).mod

        // Minecraft primero, en tres columnas armadas a mano (son pocos grupos y
        // así quedan parejas); los mods después, en columnas tipo masonry.
        const deMinecraft = nodo('div', 'ajTeclasMinecraft')
        const colsMinecraft = [nodo('div', 'ajColumna'), nodo('div', 'ajColumna'), nodo('div', 'ajColumna')]
        const COLUMNA = { movimiento: 0, vista: 0, juego: 1, barra: 2, depuracion: 2 }
        const deMods = nodo('div', 'ajColumnasTeclas')
        const tarjeta = (titulo, lista, destino) => {
            if(lista.length === 0){
                return
            }
            const c = nodo('section', 'ajGrupoTeclas')
            c.append(nodo('h4', null, titulo))
            for(const t of lista){
                const row = nodo('div', 'ajTecla')
                row.dataset.buscar = `${nombreAccion(t)} ${nombreTecla(t.tecla)} ${t.id}`.toLowerCase()
                row.append(nodo('span', 'ajTeclaNombre', nombreAccion(t)))
                const b = nodo('button', 'ajTeclaBoton', estado.capturando === t.clave ? tAj('apretaTecla') : nombreTecla(t.tecla))
                b.type = 'button'
                b.disabled = !modernas
                b.toggleAttribute('repetida', repetida(t))
                b.toggleAttribute('capturando', estado.capturando === t.clave)
                b.toggleAttribute('cambiada', Object.prototype.hasOwnProperty.call(estado.cambios, t.clave))
                b.addEventListener('click', e => {
                    e.stopPropagation()
                    empezarCaptura(t.clave)
                })
                row.append(b)
                c.append(row)
            }
            destino.append(c)
        }
        for(const [grupo, ids] of GRUPOS_TECLAS){
            const set = new Set(ids.map(i => 'key.' + i))
            tarjeta(tAj('grupo.' + grupo), teclas.filter(t => set.has(t.id)).sort((a, b) => ids.indexOf(a.id.slice(4)) - ids.indexOf(b.id.slice(4))), colsMinecraft[COLUMNA[grupo]])
        }
        tarjeta(tAj('grupo.depuracion'), teclas.filter(t => esDepuracion(t.id)), colsMinecraft[COLUMNA.depuracion])
        deMinecraft.append(...colsMinecraft.filter(c => c.childElementCount > 0))
        const porMod = new Map()
        for(const t of teclas.filter(t => !VANILLA.has(t.id) && !esDepuracion(t.id))){
            const mod = modDe(t)
            porMod.set(mod, [...(porMod.get(mod) ?? []), t])
        }
        for(const [mod, lista] of [...porMod.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { sensitivity: 'base' }))){
            tarjeta(mod, lista, deMods)
        }
        cuerpo.append(deMinecraft)
        if(deMods.childElementCount > 0){
            const titulo = nodo('h3', 'ajTituloMods', tAj('teclasMods', { n: porMod.size }))
            cuerpo.append(titulo, deMods)
        }

        aviso.hidden = true
        aviso.removeAttribute('captura')
        if(estado.capturando){
            aviso.hidden = false
            aviso.setAttribute('captura', '')
            const quitar = nodo('button', 'botonSecundario', tAj('quitarTecla'))
            quitar.type = 'button'
            quitar.addEventListener('click', e => {
                e.stopPropagation()
                asignar('key.keyboard.unknown')
            })
            aviso.replaceChildren(nodo('span', null, tAj('capturaAyuda')), quitar)
        } else if(repetidas.length > 0){
            aviso.hidden = false
            const l = repetidas[0]
            aviso.replaceChildren(nodo('strong', null, tAj('repetidaTitulo')), nodo('span', null, tAj('repetidaTexto', { acciones: l.map(nombreAccion).join(' · '), tecla: nombreTecla(l[0].tecla) })))
        }
        filtrar()
    }

    function filtrar(){
        const q = estado.busqueda.trim().toLowerCase()
        for(const row of cuerpo.querySelectorAll('.ajTecla')){
            row.hidden = q !== '' && !row.dataset.buscar.includes(q)
        }
        for(const g of cuerpo.querySelectorAll('.ajGrupoTeclas')){
            g.hidden = ![...g.querySelectorAll('.ajTecla')].some(r => !r.hidden)
        }
        const titulo = cuerpo.querySelector('.ajTituloMods')
        if(titulo){
            titulo.hidden = ![...titulo.nextElementSibling.children].some(g => !g.hidden)
        }
    }

    function asignar(tecla){
        const k = estado.capturando
        if(k == null){
            return
        }
        const { resto } = OpcionesJuego.teclaDe(valor(k))
        cambiar(k, OpcionesJuego.conFormato(original(k), tecla + resto))
        cancelarCaptura()
        pintar()
    }

    const alTeclado = e => {
        if(estado.capturando == null){
            return
        }
        e.preventDefault()
        e.stopPropagation()
        if(e.code === 'Escape'){
            cancelarCaptura()
            pintar()
            return
        }
        const t = teclaDeEvento(e)
        if(t){
            asignar(t)
        }
    }
    const alRaton = e => {
        if(estado.capturando == null || e.target.closest?.('.ajAviso')){
            return
        }
        e.preventDefault()
        e.stopPropagation()
        asignar(teclaDeRaton(e.button))
    }
    const sinMenu = e => {
        if(estado.capturando != null){
            e.preventDefault()
        }
    }

    function empezarCaptura(clave){
        estado.capturando = clave
        window.addEventListener('keydown', alTeclado, true)
        window.addEventListener('mousedown', alRaton, true)
        window.addEventListener('contextmenu', sinMenu, true)
        pintar()
    }

    function cancelarCaptura(){
        estado.capturando = null
        window.removeEventListener('keydown', alTeclado, true)
        window.removeEventListener('mousedown', alRaton, true)
        // El clic derecho que asignó una tecla dispara contextmenu justo después.
        setTimeout(() => window.removeEventListener('contextmenu', sinMenu, true), 0)
    }

    /* --- pintar --- */

    function pintar(){
        for(const b of subs.children){
            b.setAttribute('aria-selected', b.dataset.sub === estado.sub ? 'true' : 'false')
        }
        cuerpo.replaceChildren()
        aviso.hidden = true
        if(estado.datos == null){
            subs.hidden = true
            pie.hidden = true
            const vacio = nodo('div', 'ajVacio')
            vacio.append(nodo('strong', null, tAj('vacioTitulo')), nodo('span', 'textoSuave', tAj(op.esPerfil ? 'vacioPerfil' : 'vacioTexto')))
            if(!op.esPerfil){
                PerfilBase.estado().then(e => {
                    if(e != null){
                        const b = nodo('button', 'botonPrincipal', tAj('usarPerfil'))
                        b.type = 'button'
                        b.addEventListener('click', async () => {
                            await PerfilBase.aplicar(op.carpeta)
                            recargar()
                        })
                        vacio.append(b)
                    }
                }).catch(() => {})
            }
            cuerpo.append(vacio)
            return
        }
        subs.hidden = false
        if(estado.sub === 'controles'){
            pintarControles()
        } else {
            let descs = CATALOGO[estado.sub]
            if(estado.sub === 'sonido'){
                const sonidos = estado.datos.orden.filter(k => k.startsWith('soundCategory_')).map(k => rango(k, 0, 1, 0.01, pct))
                descs = [...sonidos, ...descs]
            }
            const g = grilla(descs)
            cuerpo.append(g ?? nodo('p', 'textoSuave', tAj('nadaAca')))
        }
        pintarPie()
    }

    async function recargar(){
        cancelarCaptura()
        try {
            estado.datos = await OpcionesJuego.leer(op.carpeta)
        } catch(err) {
            loggerAj.warn('No se pudo leer options.txt.', err)
            estado.datos = null
        }
        estado.cambios = {}
        cargarNombres()
        if(!op.esPerfil && estado.datos != null){
            PerfilBase.estado().then(e => {
                restablecer.hidden = e == null
            }).catch(() => {})
        } else {
            restablecer.hidden = true
        }
        pintar()
    }

    /** Nombres de las teclas de mods desde sus archivos de idioma (en segundo plano). */
    async function cargarNombres(){
        if(op.jars == null || estado.datos == null){
            return
        }
        const ids = estado.datos.orden.filter(OpcionesJuego.esTecla).map(k => k.slice(4)).filter(id => !VANILLA.has(id) && !esDepuracion(id) && !estado.nombres.has(id))
        if(ids.length === 0){
            return
        }
        try {
            const jars = await op.jars()
            const encontrados = await require('./assets/js/nombresteclas').buscar(jars, ids, idiomasMods())
            for(const [id, v] of encontrados){
                estado.nombres.set(id, v)
            }
            if(encontrados.size > 0 && estado.sub === 'controles' && estado.capturando == null && contenedor.isConnected){
                pintar()
            }
        } catch(err) {
            loggerAj.warn('No se pudieron leer los nombres de las teclas.', err)
        }
    }

    restablecer.addEventListener('click', async () => {
        try {
            const perfil = await OpcionesJuego.leer(PerfilBase.dir())
            if(perfil == null){
                return
            }
            const visibles = new Set([...Object.values(CATALOGO).flat().map(d => d.clave)])
            for(const k of estado.datos.orden){
                const mostrable = visibles.has(k) || OpcionesJuego.esTecla(k) || k.startsWith('soundCategory_')
                if(mostrable && k in perfil.valores){
                    cambiar(k, perfil.valores[k])
                }
            }
            pintar()
        } catch(err) {
            loggerAj.warn('No se pudo leer el perfil base.', err)
        }
    })
    descartar.addEventListener('click', () => {
        estado.cambios = {}
        cancelarCaptura()
        pintar()
    })
    guardar.addEventListener('click', async () => {
        if(juegoAbiertoEn(op.carpeta)){
            pendientes.textContent = tAj('juegoAbierto')
            return
        }
        guardar.disabled = true
        try {
            await OpcionesJuego.guardar(op.carpeta, estado.cambios)
            await recargar()
            pendientes.textContent = tAj('guardado')
            op.alCambiar?.()
        } catch(err) {
            loggerAj.error('No se pudieron guardar los ajustes.', err)
            pendientes.textContent = tAj('error')
            guardar.disabled = false
        }
    })

    recargar()
    return { recargar, pendientes: () => Object.keys(estado.cambios).length }
}
