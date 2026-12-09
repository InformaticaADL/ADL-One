import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import PDFDocument from 'pdfkit';

// Documentos de Contrataciones: el formulario OI-FoGe-Rhu ORIGINAL de fondo (cada página tal cual, sin cambiar su
// estructura) y encima lo que se llenó, en el lugar de cada campo. Las posiciones están medidas sobre el PDF del
// formulario (puntos, origen arriba a la izquierda, hoja carta 612 × 792).
// Un formulario sin diseño de llenado todavía devuelve su formato original en blanco.

const DIR_PDF = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'fichas-gestion-calidad', 'pdf');
const ESCALA_FONDO = 2.5; // ~180 dpi: nítido en pantalla e impreso
const TINTA = '#0B2A55';

const archivoDe = (codigo) => {
    if (!fs.existsSync(DIR_PDF)) return null;
    const nombre = fs.readdirSync(DIR_PDF).find((f) => f.toLowerCase().endsWith('.pdf') && f.startsWith(`OI-FoGe-${codigo}`)
        && !/\d/.test(f.charAt(`OI-FoGe-${codigo}`.length))); // Rhu-4 no debe tomar Rhu-43
    return nombre ? path.join(DIR_PDF, nombre) : null;
};

// Páginas del formulario como imagen (se arman una vez por formulario y quedan en memoria).
const fondos = new Map();
const paginasDe = async (codigo) => {
    if (fondos.has(codigo)) return fondos.get(codigo);
    const archivo = archivoDe(codigo);
    if (!archivo) return null;
    const require = createRequire(import.meta.url);
    const raiz = path.dirname(require.resolve('pdfjs-dist/package.json'));
    const dir = (d) => `${path.join(raiz, d).split(path.sep).join('/')}/`;
    const [{ getDocument }, { createCanvas }] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('@napi-rs/canvas')]);
    const tarea = getDocument({
        data: new Uint8Array(fs.readFileSync(archivo)), standardFontDataUrl: dir('standard_fonts'), cMapUrl: dir('cmaps'), cMapPacked: true,
        wasmUrl: dir('wasm'), isEvalSupported: false,
    });
    const doc = await tarea.promise;
    try {
        const paginas = [];
        for (let n = 1; n <= doc.numPages; n++) {
            const pagina = await doc.getPage(n);
            const base = pagina.getViewport({ scale: 1 });
            const vista = pagina.getViewport({ scale: ESCALA_FONDO });
            const lienzo = createCanvas(Math.round(vista.width), Math.round(vista.height));
            const ctx = lienzo.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, lienzo.width, lienzo.height);
            await pagina.render({ canvasContext: ctx, viewport: vista, canvas: lienzo }).promise;
            paginas.push({ imagen: await lienzo.encode('png'), ancho: base.width, alto: base.height });
            pagina.cleanup();
        }
        fondos.set(codigo, paginas);
        return paginas;
    } finally {
        await tarea.destroy();
    }
};

const texto = (v) => String(v ?? '').trim();
const fecha = (ymd) => (/^\d{4}-\d{2}-\d{2}$/.test(String(ymd || '')) ? `${ymd.slice(8, 10)}-${ymd.slice(5, 7)}-${ymd.slice(0, 4)}` : texto(ymd));
const imagenFirma = (f) => {
    const m = /^data:image\/(png|jpe?g);base64,(.+)$/.exec(String(f || ''));
    return m ? Buffer.from(m[2], 'base64') : null;
};

/**
 * Recorta una firma a su trazo: el lienzo de firma viene con mucho espacio en blanco alrededor, así que se busca el
 * recuadro de los píxeles con tinta y se recorta a eso. Devuelve { buffer, ancho, alto } del recorte, o null si está vacía.
 * Así la firma se puede centrar y asentar sobre la línea sin importar dónde la haya dibujado la persona.
 */
const recortarFirma = async (dataUri) => {
    const buf = imagenFirma(dataUri);
    if (!buf) return null;
    try {
        const { createCanvas, loadImage } = await import('@napi-rs/canvas');
        const img = await loadImage(buf);
        const w = img.width, h = img.height;
        const cv = createCanvas(w, h);
        const ctx = cv.getContext('2d');
        ctx.drawImage(img, 0, 0);
        const px = ctx.getImageData(0, 0, w, h).data;
        let minX = w, minY = h, maxX = -1, maxY = -1;
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const i = (y * w + x) * 4;
                // Tinta = opaco y no casi blanco (cubre firmas sobre fondo transparente o blanco).
                if (px[i + 3] > 24 && !(px[i] > 240 && px[i + 1] > 240 && px[i + 2] > 240)) {
                    if (x < minX) minX = x; if (x > maxX) maxX = x;
                    if (y < minY) minY = y; if (y > maxY) maxY = y;
                }
            }
        }
        if (maxX < 0) return null;
        const m = 6;
        minX = Math.max(0, minX - m); minY = Math.max(0, minY - m);
        maxX = Math.min(w - 1, maxX + m); maxY = Math.min(h - 1, maxY + m);
        const cw = maxX - minX + 1, ch = maxY - minY + 1;
        const out = createCanvas(cw, ch);
        out.getContext('2d').drawImage(cv, minX, minY, cw, ch, 0, 0, cw, ch);
        return { buffer: await out.encode('png'), ancho: cw, alto: ch };
    } catch {
        return null; // si algo falla, se usa la firma sin recortar
    }
};

/** Dibuja la firma recortada centrada en (cx) con su base en (baseY), escalada a lo más `maxAncho`×`maxAlto`. */
const firmaCentrada = (doc, firma, cx, baseY, maxAncho, maxAlto) => {
    if (!firma) return;
    const escala = Math.min(maxAncho / firma.ancho, maxAlto / firma.alto);
    const ancho = firma.ancho * escala, alto = firma.alto * escala;
    try { doc.image(firma.buffer, cx - ancho / 2, baseY - alto, { width: ancho, height: alto }); } catch { /* firma ilegible */ }
};

// Herramientas de llenado sobre la página.
const escribir = (doc, str, x, y, { ancho, alto, tamano = 10, negrita = false } = {}) => {
    const t = texto(str);
    if (!t) return;
    doc.font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(tamano).fillColor(TINTA)
        .text(t, x, y, { width: ancho, height: alto, lineGap: 1, ellipsis: !!alto });
};
/** «X» centrada en una casilla. */
const marcar = (doc, cx, cy, si, tamano = 11) => {
    if (!si) return;
    doc.font('Helvetica-Bold').fontSize(tamano).fillColor(TINTA);
    const w = doc.widthOfString('X');
    doc.text('X', cx - w / 2, cy - tamano * 0.36, { lineBreak: false });
};

// ── OI-FoGe-Rhu-43 · Evaluación/Entrevista de Candidato ─────────────────────────────────────────────────────────────
// Cualidades en el orden de la tabla del formulario (fila por fila); la fila 7 tiene la última celda vacía.
export const CUALIDADES_RHU43 = [
    ['Buena Comunicación', 'Ordenado en ideas', 'Tranquilidad'],
    ['Honestidad', 'Dinamismo', 'Proactividad'],
    ['Trabajo en equipo', 'Responsabilidad', 'Probidad'],
    ['Cordialidad', 'Respeto', 'Creatividad'],
    ['Compromiso', 'Puntualidad', 'Orden'],
    ['Trabajo en equipo', 'Disposición horas extras', 'Trabajo bajo presión'],
    ['Interés por aprender', 'Orientado al logro', null],
];
const COL_CASILLA = [88.5, 239, 390];
const FILA_CUALIDAD = [178, 192, 206, 221, 235, 249, 263];

const llenarRhu43 = (doc, pagina, d) => {
    if (pagina === 0) {
        escribir(doc, d.nombre, 202, 225, { ancho: 330 });
        escribir(doc, fecha(d.fecha), 202, 250, { ancho: 330 });
        escribir(doc, d.cargo, 202, 275, { ancho: 330 });
        const entrevistadores = Array.isArray(d.entrevistadores) ? d.entrevistadores : [];
        [299, 325, 347, 369].forEach((y, i) => escribir(doc, entrevistadores[i], 202, y, { ancho: 330 }));
        marcar(doc, 229, 425.5, d.cv === 'INTERNET');
        marcar(doc, 332, 425.5, d.cv === 'CONTACTO');
        marcar(doc, 461.5, 425.5, d.cv === 'PERSONAL');
        marcar(doc, 229, 445, d.modalidad === 'PRESENCIAL');
        marcar(doc, 332, 445, d.modalidad === 'VIRTUAL');
        marcar(doc, 461.5, 445, d.modalidad === 'TELEFONICA');
        escribir(doc, d.link, 222, 464, { ancho: 308, tamano: 9 });
        escribir(doc, d.observaciones, 86, 506, { ancho: 440, alto: 134, tamano: 9.5 });
    } else if (pagina === 1) {
        const marcadas = new Set(Array.isArray(d.cualidades) ? d.cualidades : []);
        FILA_CUALIDAD.forEach((y, f) => COL_CASILLA.forEach((x, c) => {
            if (CUALIDADES_RHU43[f][c]) marcar(doc, x, y, marcadas.has(`${f}-${c}`), 10);
        }));
        marcar(doc, 89.5, 346, d.psicologo === 'APLICA', 13);
        marcar(doc, 241.5, 346, d.psicologo === 'NO_APLICA', 13);
        marcar(doc, 87.5, 434, d.definicion === 'INICIO', 13);
        marcar(doc, 242, 434, d.definicion === 'PAUSA', 13);
        marcar(doc, 394.5, 434, d.definicion === 'NO_CONTINUA', 13);
        escribir(doc, fecha(d.fecha_cierre), 252, 524, { ancho: 128 });
        // La firma va centrada, con su base justo encima del nombre del responsable (que va sobre la línea).
        firmaCentrada(doc, d._firma, 337, 591, 180, 44);
        escribir(doc, [d.responsable_nombre, d.responsable_cargo].map(texto).filter(Boolean).join(' · '), 240, 593, { ancho: 200, tamano: 8.5 });
    }
};

// ── OI-FoGe-Rhu-02 · Ficha de Contratación ──────────────────────────────────────────────────────────────────────────
const llenarRhu02 = (doc, pagina, d) => {
    if (pagina !== 0) return;
    // Y de cada valor = línea del campo (medida en el PDF) − 8, para que el texto se asiente sobre la línea.
    escribir(doc, d.fecha_contrato ? fecha(d.fecha_contrato) : '', 462, 171, { ancho: 120 });
    escribir(doc, d.nombre_completo, 184, 225, { ancho: 350 });
    escribir(doc, d.rut, 184, 239, { ancho: 350 });
    escribir(doc, fecha(d.fecha_nacimiento), 184, 253, { ancho: 200 });
    escribir(doc, d.domicilio, 184, 268, { ancho: 350 });
    escribir(doc, d.telefono, 184, 282, { ancho: 190 });
    escribir(doc, d.contacto, 184, 296, { ancho: 190 });
    escribir(doc, d.telefono_contacto, 447, 296, { ancho: 112, alto: 10, tamano: 9 });
    marcar(doc, 205, 316, d.estado_civil === 'SOLTERO');
    marcar(doc, 306, 316, d.estado_civil === 'CASADO');
    escribir(doc, d.hijos, 436, 312, { ancho: 20, alto: 11 });
    escribir(doc, d.titulo, 184, 328, { ancho: 350 });
    escribir(doc, d.banco, 184, 342, { ancho: 180 });
    escribir(doc, d.cuenta, 455, 342, { ancho: 72 });
    escribir(doc, d.afp, 162, 387, { ancho: 180 });
    escribir(doc, d.salud === 'ISAPRE' ? d.isapre_nombre : '', 162, 405, { ancho: 180 });
    marcar(doc, 416, 405, d.salud === 'FONASA');
    escribir(doc, d.cargo, 140, 548, { ancho: 340 });
    marcar(doc, 64, 598, d.tipo_contrato === 'TEMPORAL');
    marcar(doc, 64, 612, d.tipo_contrato === 'INDEFINIDO');
    marcar(doc, 218, 598, d.tipo_contrato === 'REEMPLAZO');
    marcar(doc, 218, 612, d.tipo_contrato === 'MEDIO_TIEMPO');
    escribir(doc, d.remuneracion, 455, 610, { ancho: 95 });
    escribir(doc, d.observaciones, 142, 522, { ancho: 384, alto: 14, tamano: 8 });
};

// ── OI-FoGe-Rhu-14 · Solicitud Inicio Proceso de Contratación ───────────────────────────────────────────────────────
const DOCS_RHU14 = ['cv', 'titulo', 'afp', 'salud', 'antecedentes', 'licencia', 'hoja_vida'];
const FILA_DOC_RHU14 = [319, 333, 348, 362, 376, 390, 404];
const llenarRhu14 = (doc, pagina, d) => {
    if (pagina !== 0) return;
    escribir(doc, d.nombre, 244, 198, { ancho: 285, tamano: 9 });
    escribir(doc, fecha(d.fecha_ingreso), 244, 212, { ancho: 285, tamano: 9 });
    escribir(doc, d.cargo, 244, 227, { ancho: 285, tamano: 9 });
    escribir(doc, d.remuneracion, 244, 241, { ancho: 285, tamano: 9 });
    escribir(doc, d.cuenta_banco, 244, 255, { ancho: 285, tamano: 9 });
    escribir(doc, d.tipo_contrato, 244, 269, { ancho: 285, tamano: 9 });
    // Checklist de documentos: C / NC / NA en tres columnas y su observación.
    const docs = d.documentos && typeof d.documentos === 'object' ? d.documentos : {};
    DOCS_RHU14.forEach((k, i) => {
        const v = docs[k];
        marcar(doc, 345, FILA_DOC_RHU14[i] + 6, v === 'C', 9);
        marcar(doc, 378, FILA_DOC_RHU14[i] + 6, v === 'NC', 9);
        marcar(doc, 411, FILA_DOC_RHU14[i] + 6, v === 'NA', 9);
        escribir(doc, docs[`${k}_obs`], 440, FILA_DOC_RHU14[i], { ancho: 90, tamano: 7.5 });
    });
    escribir(doc, d.responsable, 239, 548, { ancho: 290, tamano: 9 });
};

// ── OI-FoGe-Rhu-01 · Contrato de trabajo (datos del candidato en la página 1) ───────────────────────────────────────
const llenarRhu01 = (doc, pagina, d) => {
    if (pagina !== 0) return;
    // Cada valor se alinea con la línea de texto del contrato (baseline ≈ y0 del hueco + 9).
    escribir(doc, [d.ciudad, d.fecha_contrato ? fecha(d.fecha_contrato) : ''].map(texto).filter(Boolean).join(', '), 106, 226, { ancho: 170, alto: 11, tamano: 9 });
    escribir(doc, d.nombre, 461, 265, { ancho: 66, alto: 10, tamano: 7 });
    escribir(doc, d.nacionalidad, 157, 277, { ancho: 54, alto: 10, tamano: 7.5 });
    escribir(doc, fecha(d.fecha_nacimiento), 282, 277, { ancho: 58, alto: 10, tamano: 8 });
    escribir(doc, d.rut, 381, 277, { ancho: 58, alto: 10, tamano: 8 });
    escribir(doc, d.estado_civil, 88, 290, { ancho: 115, alto: 10, tamano: 8 });
    escribir(doc, d.domicilio, 233, 290, { ancho: 86, alto: 10, tamano: 7 });
    escribir(doc, d.cargo, 113, 342, { ancho: 97, alto: 10, tamano: 6.5 });
    escribir(doc, d.sueldo, 95, 568, { ancho: 80, alto: 11, tamano: 9 });
};

/** Formularios que ya se llenan en ADL One, con la función que escribe sus datos en cada página. */
export const LLENADO = { 'Rhu-43': llenarRhu43, 'Rhu-02': llenarRhu02, 'Rhu-14': llenarRhu14, 'Rhu-01': llenarRhu01 };

export const tieneFormato = (codigo) => !!archivoDe(codigo);

/** PDF del formulario con sus datos encima. Sin diseño de llenado: el formato original en blanco. */
export const pdfFormulario = async (codigo, datos = {}) => {
    const llenar = LLENADO[codigo];
    const archivo = archivoDe(codigo);
    if (!archivo) throw Object.assign(new Error(`El formulario ${codigo} no está cargado en Fichas.`), { statusCode: 404 });
    if (!llenar) return fs.readFileSync(archivo);
    // La firma se recorta una vez (es asíncrono) antes de dibujar las páginas.
    const d = datos || {};
    const datosConFirma = d.firma ? { ...d, _firma: await recortarFirma(d.firma) } : d;
    const paginas = await paginasDe(codigo);
    const doc = new PDFDocument({ autoFirstPage: false, margin: 0, info: { Title: `OI-FoGe-${codigo}`, Author: 'ADL One' } });
    const partes = [];
    const listo = new Promise((resolve, reject) => {
        doc.on('data', (c) => partes.push(c));
        doc.on('end', () => resolve(Buffer.concat(partes)));
        doc.on('error', reject);
    });
    paginas.forEach((p, i) => {
        doc.addPage({ size: [p.ancho, p.alto], margin: 0 });
        doc.image(p.imagen, 0, 0, { width: p.ancho, height: p.alto });
        llenar(doc, i, datosConFirma);
    });
    doc.end();
    return listo;
};
