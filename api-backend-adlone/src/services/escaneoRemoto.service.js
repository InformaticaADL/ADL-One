import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import QRCode from 'qrcode';
import PDFDocument from 'pdfkit';
import { urlPublica } from './firmaRemota.service.js';
import { verificarCodigo, verificacionActiva } from './codigoFormulario.js';
import logger from '../utils/logger.js';

// Escanear un documento firmado con el celular (Contrataciones). La web crea una sesión y muestra un QR; el celular
// abre una página pública (/escaneo/<token>), toma una foto por hoja con la cámara del teléfono y las envía. El servidor
// arma UN PDF con todas las hojas y lo guarda como documento del formulario (lo mismo que «Subir documento firmado»).
// La página está en /firma/escaneo/<token> (la ruta que publica nginx). El token es la llave (64 hex, un solo uso) y vence
// a los 20 minutos. La página del celular no muestra datos personales.

const DURACION_MS = 20 * 60 * 1000;
const sesiones = new Map(); // token → sesión

const error = (mensaje, statusCode = 400) => Object.assign(new Error(mensaje), { statusCode });

const limpiarVencidas = () => {
    const ahora = Date.now();
    for (const [t, s] of sesiones) if (s.expira + 5 * 60 * 1000 < ahora) sesiones.delete(t);
};

const vigente = (token) => {
    limpiarVencidas();
    const s = sesiones.get(token);
    if (!s) throw error('El código QR no existe o ya se usó. Genere uno nuevo desde ADL One.', 404);
    if (s.expira < Date.now()) throw error('El código QR venció. Genere uno nuevo desde ADL One.', 410);
    return s;
};

/**
 * Dirección que abre el celular: la misma base que la firma con el celular (FIRMA_REMOTA_URL_BASE o la IP del servidor),
 * en /firma/escaneo/<token>. Va dentro de /firma/ porque en el servidor nginx publica solo /firma/.
 */
export const urlEscaneo = (req, token) => urlPublica(req, token).replace(/\/firma\/([a-f0-9]{64})$/, '/firma/escaneo/$1');

/**
 * PDF con una hoja por imagen. Por omisión cada página tiene la proporción de su foto (ancho carta). Con tamanoFijo, todas
 * las páginas son carta (vertical, u horizontal si la hoja es apaisada) y la hoja entera se ajusta a la página, centrada.
 */
export const pdfDeImagenes = (imagenes, { tamanoFijo = false } = {}) => new Promise((resolve, reject) => {
    const doc = new PDFDocument({ autoFirstPage: false, margin: 0, info: { Title: 'Documento escaneado', Author: 'ADL One' } });
    const partes = [];
    doc.on('data', (c) => partes.push(c));
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);
    try {
        for (const img of imagenes) {
            const abierta = doc.openImage(img);
            if (tamanoFijo) {
                const pagina = abierta.width > abierta.height ? [792, 612] : [612, 792];
                doc.addPage({ size: pagina, margin: 0 });
                doc.image(abierta, 0, 0, { fit: pagina, align: 'center', valign: 'center' });
                continue;
            }
            const ancho = 612;
            const alto = Math.round(ancho * (abierta.height / abierta.width));
            doc.addPage({ size: [ancho, alto], margin: 0 });
            doc.image(abierta, 0, 0, { width: ancho, height: alto });
        }
        doc.end();
    } catch (e) {
        reject(error(`Una de las hojas no es una imagen válida: ${e.message}`));
    }
});

/**
 * Las hojas deben ser del formulario pedido: su encabezado trae «CÓDIGO: OI-FoGe/Rhu-16». Si no, se rechaza con un
 * mensaje que el celular muestra tal cual; la sesión sigue abierta para escanear de nuevo.
 */
const exigirCodigo = async (codigo, imagenes) => {
    let r;
    try {
        r = await verificarCodigo(codigo, imagenes);
    } catch (e) {
        logger.error('[EscaneoRemoto] No se pudo leer el código de las hojas:', e);
        throw error('No se pudo revisar el documento. Intente de nuevo en un momento.', 503);
    }
    if (r.valido) return;
    const esperado = `OI-FoGe/${codigo}`;
    if (r.otros.length) {
        throw error(`Documento inválido, intente con otro documento. Este escaneo es para el ${esperado} y ${r.otros.length > 1 ? 'hay hojas de' : 'se leyó el'} ${r.otros.map((n) => `OI-FoGe/Rhu-${String(n).padStart(2, '0')}`).join(', ')}.`, 422);
    }
    throw error(`Documento inválido, intente con otro documento. Este escaneo es para el ${esperado}: fotografíe la hoja completa, con el código del encabezado visible y bien iluminado.`, 422);
};

const escaneoRemotoService = {
    /** Crea la sesión para un formulario de un proceso y devuelve el QR. `guardar(archivo)` sube el PDF armado. */
    async crear({ titulo, subtitulo, usuario, url, guardar, codigo }) {
        const token = crypto.randomBytes(32).toString('hex');
        const enlace = url(token);
        sesiones.set(token, {
            titulo: String(titulo || 'Documento').slice(0, 120),
            subtitulo: String(subtitulo || '').slice(0, 160),
            // Formulario que se espera (ej. 'Rhu-16'): las hojas deben traer ese código impreso, si no se rechazan.
            codigo: codigo || null,
            usuario, guardar,
            estado: 'PENDIENTE', paginas: 0, documentos: null, mensaje: null,
            expira: Date.now() + DURACION_MS,
        });
        const qr = await QRCode.toDataURL(enlace, { margin: 1, width: 320, errorCorrectionLevel: 'M' });
        return { token, url: enlace, qr, expira: new Date(Date.now() + DURACION_MS).toISOString() };
    },

    /** Lo que muestra la página del celular. */
    info(token) {
        const s = vigente(token);
        return { titulo: s.titulo, subtitulo: s.subtitulo, estado: s.estado };
    },

    /** El celular envía las hojas (imágenes, en orden): se arma el PDF y se guarda en el proceso. */
    async recibir(token, archivos, carpetaTemporal) {
        const s = vigente(token);
        if (s.estado === 'LISTO') throw error('Este documento ya se envió. Para escanear otro, genere un QR nuevo.', 409);
        if (s.estado === 'SUBIENDO') throw error('El documento se está guardando; espere un momento.', 409);
        if (!archivos?.length) throw error('No llegó ninguna hoja.');
        s.estado = 'SUBIENDO';
        s.mensaje = null;
        try {
            if (s.codigo && verificacionActiva()) await exigirCodigo(s.codigo, archivos.map((a) => a.buffer));            const pdf = await pdfDeImagenes(archivos.map((a) => a.buffer));
            fs.mkdirSync(carpetaTemporal, { recursive: true });
            const ruta = path.join(carpetaTemporal, `escaneo-${crypto.randomBytes(8).toString('hex')}.pdf`);
            fs.writeFileSync(ruta, pdf);
            const documentos = await s.guardar({ path: ruta, originalname: 'documento escaneado.pdf', mimetype: 'application/pdf', size: pdf.length }, s.usuario);
            s.estado = 'LISTO';
            s.paginas = archivos.length;
            s.documentos = documentos;
            // La web ve el resultado unos minutos más; después la sesión se borra.
            s.expira = Math.min(s.expira, Date.now() + 5 * 60 * 1000);
            return { paginas: archivos.length };
        } catch (e) {
            s.estado = 'PENDIENTE';
            // El rechazo por documento equivocado también se ve en la web, no solo en el celular.
            if (e.statusCode === 422) s.mensaje = e.message;
            throw e;
        }
    },

    /** Para la web: si ya llegó el documento (y la lista de documentos del proceso actualizada). */
    estado(token, idUsuario) {
        const s = sesiones.get(token);
        if (!s) return { estado: 'VENCIDO' };
        if (idUsuario && s.usuario?.id && Number(s.usuario.id) !== Number(idUsuario)) throw error('Esta sesión de escaneo es de otro usuario.', 403);
        if (s.expira < Date.now() && s.estado !== 'LISTO') return { estado: 'VENCIDO' };
        return { estado: s.estado, paginas: s.paginas, documentos: s.estado === 'LISTO' ? s.documentos : null, mensaje: s.mensaje };
    },

    cerrar(token) { sesiones.delete(token); },
};

export default escaneoRemotoService;
