import fs from 'fs';
import logger from '../utils/logger.js';
import { verificarCodigo, verificacionActiva } from './codigoFormulario.js';
import { paginasPdf } from './cargaCodigo.service.js';
import contratacionesService from './contrataciones.service.js';

// «Subir documento» en Qué sigue (Contrataciones): en vez de llenar el formulario en ADL One, se sube su documento ya
// firmado (PDF o foto) y el formulario queda completo con él. Antes de guardar nada se revisa con OCR local que las hojas
// traigan impreso el código del formulario (OI-FoGe/Rhu-XX), con la misma regla del escaneo con el celular: al menos una
// hoja con ese código y ninguna con el de otro formulario. ESCANEO_VERIFICAR_CODIGO=0 apaga la revisión.

const MAX_HOJAS = 60; // un formulario tiene pocas hojas; más es casi seguro otro documento (y el OCR toma 1-2 s por hoja)
const error = (mensaje, statusCode = 400) => Object.assign(new Error(mensaje), { statusCode });
const rhu = (n) => `OI-FoGe/Rhu-${String(n).padStart(2, '0')}`;

const exigirCodigo = async (codigo, archivo) => {
    const buffer = fs.readFileSync(archivo.path);
    let r;
    try {
        const imagenes = archivo.mimetype === 'application/pdf' ? await paginasPdf(buffer) : [buffer];
        if (imagenes.length > MAX_HOJAS) throw error(`El documento tiene ${imagenes.length} hojas: suba solo las del OI-FoGe/${codigo}.`);
        r = await verificarCodigo(codigo, imagenes);
    } catch (e) {
        if (e.statusCode) throw e;
        logger.error('[DocumentoCompleto] No se pudo leer el código de las hojas:', e);
        throw error('No se pudo revisar el documento. Intente de nuevo en un momento.', 503);
    }
    if (r.valido) return;
    const esperado = `OI-FoGe/${codigo}`;
    if (r.otros.length) {
        throw error(`El documento no corresponde: este formulario es el ${esperado} y ${r.otros.length > 1 ? 'hay hojas de' : 'se leyó el'} ${r.otros.map(rhu).join(', ')}.`, 422);
    }
    throw error(`No se ve el código ${esperado} en el documento. Suba la hoja completa, con el código del encabezado visible y legible.`, 422);
};

/**
 * Sube el documento firmado de un formulario del paso en que va el proceso y lo da por completo. `archivo`: el que dejó
 * multer en la carpeta temporal. `decision`: { definicion | aprueba | cumple } cuando el formulario decide el camino.
 * Devuelve { proceso, documentos }.
 */
export const completarConDocumento = async (id, codigo, archivo, decision, usuario) => {
    try {
        if (!archivo) throw error('Adjunte el documento (PDF o imagen).');
        const { paso } = await contratacionesService.revisarCompletablePorDocumento(id, codigo, decision);
        const verificar = verificacionActiva();
        if (verificar) await exigirCodigo(codigo, archivo);
        const documentos = await contratacionesService.subirDocumento(id, paso, codigo, archivo, usuario, { origen: 'SUBIDO', verificado: verificar });
        const proceso = await contratacionesService.completarPorDocumento(id, codigo, decision, usuario);
        return { proceso, documentos };
    } finally {
        // subirDocumento mueve el archivo; si algo falló antes, no debe quedar en la carpeta temporal.
        if (archivo?.path && fs.existsSync(archivo.path)) fs.rm(archivo.path, { force: true }, () => {});
    }
};

export default { completarConDocumento };
