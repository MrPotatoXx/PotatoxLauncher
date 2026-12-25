/**
 * Proceso aparte que comprime un mundo en un .zip sin trabar el launcher.
 *
 * Recibe: { origen, destino }. Nunca sobrescribe: si destino ya existe, termina
 * con error. Escribe primero a "<destino>.parcial" y lo renombra al final, así
 * un respaldo cortado a mitad no queda con el nombre bueno.
 *
 * Responde: { tipo: 'listo', bytes } o { tipo: 'error', mensaje }.
 */
const fs = require('fs')
const path = require('path')
const AdmZip = require('adm-zip')

process.on('message', ({ origen, destino }) => {
    const parcial = destino + '.parcial'
    try {
        if(fs.existsSync(destino)){
            throw new Error('Ya existe un respaldo con ese nombre.')
        }
        fs.mkdirSync(path.dirname(destino), { recursive: true })
        const zip = new AdmZip()
        // session.lock lo tiene abierto el juego y no hace falta para restaurar.
        zip.addLocalFolder(origen, path.basename(origen), ruta => !/(^|[\\/])session\.lock$/.test(ruta))
        zip.writeZip(parcial)
        if(fs.existsSync(destino)){
            throw new Error('Ya existe un respaldo con ese nombre.')
        }
        fs.renameSync(parcial, destino)
        process.send({ tipo: 'listo', bytes: fs.statSync(destino).size })
    } catch(err) {
        try {
            fs.rmSync(parcial, { force: true })
        } catch(_e) {
            // Nada que limpiar.
        }
        process.send({ tipo: 'error', mensaje: err.message })
    }
})
