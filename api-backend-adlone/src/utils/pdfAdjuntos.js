import fs from 'fs';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { loadImage, createCanvas } from '@napi-rs/canvas';
import logger from './logger.js';

// Une el PDF de una ficha (OI-FoGe-42, etc.) con sus documentos asociados en un solo PDF: primero la ficha y luego cada
// adjunto, empezando en hoja nueva y con un pie que dice qué documento es. Los PDF van tal cual; las imágenes (incluidas
// las que suben los usuarios: webp/heic) se convierten a una hoja por foto. Lo que no se pueda leer se omite sin romper
// la descarga: el resultado siempre trae al menos la ficha. Se usa al ver y al descargar la ficha, no al archivarla.

const IMAGENES_DIRECTAS = ['.jpg', '.jpeg', '.png'];

// Helvetica (fuente estándar del PDF) solo escribe Latin-1: el resto se reemplaza para que no falle el pie de página.
const latin1 = (t) => String(t ?? '')
    .replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/…/g, '...')
    .replace(/[^\u0000-ÿ]/g, '?');

/** Un adjunto (buffer + extensión) como PDFDocument independiente. */
const adjuntoComoPdf = async (buffer, extension) => {
    const ext = String(extension || '').toLowerCase();
    if (buffer.subarray(0, 5).toString('latin1') === '%PDF-' || ext === '.pdf') {
        return PDFDocument.load(buffer, { ignoreEncryption: true });
    }
    const doc = await PDFDocument.create();
    let imagen;
    if (ext === '.png') imagen = await doc.embedPng(buffer);
    else if (IMAGENES_DIRECTAS.includes(ext)) imagen = await doc.embedJpg(buffer);
    else {
        // webp/heic/gif/bmp/tiff: se decodifican y se re-codifican como JPEG para incrustarlas.
        const img = await loadImage(buffer);
        const lienzo = createCanvas(img.width, img.height);
        lienzo.getContext('2d').drawImage(img, 0, 0);
        imagen = await doc.embedJpg(lienzo.toBuffer('image/jpeg', 90));
    }
    // Una foto por hoja: carta vertical u horizontal según la foto, ajustada con margen y centrada.
    const [ancho, alto] = imagen.width > imagen.height ? [792, 612] : [612, 792];
    const pagina = doc.addPage([ancho, alto]);
    const escala = Math.min((ancho - 60) / imagen.width, (alto - 70) / imagen.height, 1);
    const w = imagen.width * escala, h = imagen.height * escala;
    pagina.drawImage(imagen, { x: (ancho - w) / 2, y: (alto - h) / 2 + 8, width: w, height: h });
    return doc;
};

/**
 * Une el PDF de la ficha con sus adjuntos.
 * @param {Buffer} fichaBuffer  PDF de la ficha ya generado.
 * @param {{ruta:string, extension:string, titulo?:string}[]} adjuntos  Archivos en disco a anexar, en orden.
 * @returns {Promise<Buffer>}  La ficha con los adjuntos anexados; la ficha sola si no hay adjuntos legibles.
 */
export const unirFichaConAdjuntos = async (fichaBuffer, adjuntos = []) => {
    const lista = (adjuntos || []).filter((a) => a?.ruta && fs.existsSync(a.ruta));
    if (!lista.length) return fichaBuffer;

    const salida = await PDFDocument.create();
    const ficha = await PDFDocument.load(fichaBuffer, { ignoreEncryption: true });
    (await salida.copyPages(ficha, ficha.getPageIndices())).forEach((p) => salida.addPage(p));

    const font = await salida.embedFont(StandardFonts.Helvetica);
    const gris = rgb(0.42, 0.47, 0.53);
    let anexados = 0;

    for (const a of lista) {
        try {
            const doc = await adjuntoComoPdf(fs.readFileSync(a.ruta), a.extension);
            const copiadas = await salida.copyPages(doc, doc.getPageIndices());
            copiadas.forEach((p, i) => {
                salida.addPage(p);
                const { width } = p.getSize();
                let s = latin1(`Documento asociado: ${a.titulo || 'adjunto'} · hoja ${i + 1} de ${copiadas.length}`);
                while (s.length > 10 && font.widthOfTextAtSize(s, 7) > width - 40) s = s.slice(0, -4) + '...';
                p.drawRectangle({ x: 14, y: 4, width: font.widthOfTextAtSize(s, 7) + 8, height: 11, color: rgb(1, 1, 1), opacity: 0.85 });
                p.drawText(s, { x: 18, y: 7, size: 7, font, color: gris });
            });
            anexados++;
        } catch (e) {
            logger.warn(`[pdfAdjuntos] No se pudo anexar «${a.titulo || a.ruta}»: ${e.message}`);
        }
    }

    if (!anexados) return fichaBuffer;
    return Buffer.from(await salida.save());
};

export default unirFichaConAdjuntos;
