/**
 * Ayudas para poner texto ajeno (Modrinth, servidores, archivos, GitHub) en la
 * página sin que se interprete como HTML. La ventana principal tiene acceso a
 * Node, así que un HTML inyectado es peligroso: por defecto, todo va escapado.
 */

/** Escapa & < > " ' para usar el texto dentro de HTML o de un atributo. */
function escapar(texto){
    return String(texto ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
}

/* global DOMParser */
const ETIQUETAS_PERMITIDAS = new Set(['P', 'BR', 'UL', 'OL', 'LI', 'STRONG', 'B', 'EM', 'I', 'CODE', 'PRE', 'H1', 'H2', 'H3', 'H4', 'BLOCKQUOTE', 'A', 'HR'])

/**
 * Deja solo HTML de texto simple (párrafos, listas, negrita, enlaces https).
 * Para notas de versión que vienen de GitHub ya en HTML. Necesita DOM (renderer).
 * Lo que no está permitido se cambia por su texto; los atributos se borran salvo
 * href https en los enlaces.
 */
function limpiarHtml(html){
    const doc = new DOMParser().parseFromString(`<body>${String(html ?? '')}</body>`, 'text/html')
    const limpiar = nodo => {
        for(const hijo of [...nodo.childNodes]){
            if(hijo.nodeType === 3){
                continue
            }
            if(hijo.nodeType !== 1 || !ETIQUETAS_PERMITIDAS.has(hijo.tagName)){
                // Scripts, estilos, iframes, imágenes, etc.: fuera (el texto de los inofensivos queda).
                if(hijo.nodeType === 1 && !['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'TEMPLATE', 'SVG', 'MATH'].includes(hijo.tagName)){
                    limpiar(hijo)
                    hijo.replaceWith(...hijo.childNodes)
                } else {
                    hijo.remove()
                }
                continue
            }
            const href = hijo.tagName === 'A' ? hijo.getAttribute('href') : null
            for(const a of [...hijo.attributes]){
                hijo.removeAttribute(a.name)
            }
            if(href && /^https:\/\//i.test(href)){
                hijo.setAttribute('href', href)
            }
            limpiar(hijo)
        }
    }
    limpiar(doc.body)
    return doc.body.innerHTML
}

module.exports = { escapar, limpiarHtml }
