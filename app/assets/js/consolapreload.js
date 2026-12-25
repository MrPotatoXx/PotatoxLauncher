// Puente mínimo para la ventana de la consola (aislada, sin Node).
const { contextBridge, ipcRenderer } = require('electron')

const CANALES = ['consola:inicio', 'consola:lineas', 'consola:fin']

contextBridge.exposeInMainWorld('consola', {
    al(canal, fn){
        if(CANALES.includes(canal)){
            ipcRenderer.on(canal, (_e, datos) => fn(datos))
        }
    },
    copiar: texto => ipcRenderer.invoke('consola:copiar', String(texto)),
    abrirCarpeta: () => ipcRenderer.send('consola:abrirCarpeta'),
    reportar: () => ipcRenderer.invoke('consola:reportar')
})
