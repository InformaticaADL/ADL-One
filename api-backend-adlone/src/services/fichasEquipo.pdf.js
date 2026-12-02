import PDFDocument from 'pdfkit';
import { PNG } from 'pngjs';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import logger from '../utils/logger.js';

// PDF de los formularios de equipo, réplica de los Word de Gestión de Calidad:
//   OI-FoGe-22  Ficha Técnica de Equipos   (A4 horizontal)
//   OI-FoGe-24  Historial de Equipo        (A4 vertical, una hoja por año)
//   OI-FoGe-36  Ficha Entrega de Equipo    (A4 vertical)
//   OI-FoGe-42  Recepción, Puesta en Marcha y Verificación de Equipo (A4 vertical)
// Mismo encabezado (logo, "FORMULARIO GENERAL DE GESTIÓN", área, versión y
// fechas) y mismas tablas que el formato. Las páginas se manejan a mano (margen
// 0) para que pdfkit no abra hojas solas al escribir cerca del borde.

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let logoBuffer = null;
try {
    logoBuffer = fs.readFileSync(path.resolve(__dirname, '../assets/logo-adl-formulario.jpeg'));
} catch (e) {
    logger.warn('No se encontró el logo de los formularios de equipo: ' + e.message);
}

const NEGRO = '#000';
const AZUL_TITULO = '#1f3a93';
const PIE_CONTROLADO = 'Este documento es válido sólo si es observado desde del sistema informático ADL ONE o si es la copia impresa timbrada como “Documento Controlado”. Copias en otros medios u observadas desde otras fuentes no serán documentos controlados.';

export const FORMATOS = {
    tecnica: { codigo: 'OI-FoGe-22', nombre: 'Ficha Técnica de Equipos', version: 'Versión 01', vigencia: '20/06/2016', revision: '12/01/2026', colorTitulo: AZUL_TITULO, pie: true },
    historial: { codigo: 'OI-FoGe-24', nombre: 'Historial de equipo', version: 'Versión 01', vigencia: '20/06/2016', revision: '12/01/2026', colorTitulo: NEGRO, pie: true },
    entrega: { codigo: 'OI-FoGe-36', nombre: 'Ficha Entrega de Equipo', version: 'Versión 01', vigencia: '10/03/2013', revision: '12/01/2026', colorTitulo: NEGRO, pie: false },
    caudal: { codigo: 'OI-FoGe-30', nombre: 'Verificación Intermedia Sonda Caudal', version: 'Versión 01', vigencia: '20/06/2016', revision: '12/01/2026', colorTitulo: NEGRO, pie: true, barras: true },
    recepcion: { codigo: 'OI-FoGe-42', nombre: 'Recepción, Puesta en Marcha y Verificación de Equipo', version: 'Versión 01', vigencia: '28/12/2020', revision: '12/01/2026', colorTitulo: NEGRO, pie: false, titulo: 'FORMULARIO\nDE\nGENERAL DE GESTIÓN' },
    // G. Calidad → Calidad (calidad.pdf.js): quejas, auditorías internas y acciones correctivas.
    accion: { codigo: 'OI-FoGe-02', nombre: 'Acción Correctiva', version: 'Versión 02', vigencia: '20/06/2016', revision: '12/01/2026', colorTitulo: NEGRO, pie: true },
    listado_qa: { codigo: 'OI-FoGe-06', nombre: 'Listado de Quejas y Apelaciones', version: 'Versión 01', vigencia: '20/06/2016', revision: '12/01/2026', colorTitulo: NEGRO, pie: true },
    programa: { codigo: 'OI-FoGe-07', nombre: 'Programa Anual de Auditorías Internas', version: 'Versión 02', vigencia: '20/06/2016', revision: '12/01/2026', colorTitulo: NEGRO, pie: true },
    plan: { codigo: 'OI-FoGe-08', nombre: 'Plan de Auditoría Interna', version: 'Versión 01', vigencia: '20/06/2016', revision: '12/01/2026', colorTitulo: NEGRO, pie: true },
    hallazgos: { codigo: 'OI-FoGe-09', nombre: 'Hallazgos de Auditoría', version: 'Versión 01', vigencia: '20/06/2016', revision: '12/01/2026', colorTitulo: NEGRO, pie: true },
    reunion: { codigo: 'OI-FoGe-10', nombre: 'Reunión Inicial y Final Auditoría Interna', version: 'Versión 01', vigencia: '20/06/2016', revision: '12/01/2026', colorTitulo: NEGRO, pie: true },
    informe: { codigo: 'OI-FoGe-11', nombre: 'Informe de Auditorías Internas', version: 'Versión 01', vigencia: '20/06/2016', revision: '12/01/2026', colorTitulo: NEGRO, pie: true },
    // G.C. Medio Ambiente: verificaciones que se llenan en terreno a partir de un muestreo. Las dos OI-FoMa
    // llevan el encabezado «FORMULARIO OPERACIONAL» del área de Medio Ambiente, no el general de gestión.
    verif_equipos: { codigo: 'OI-FoGe-26', nombre: 'Lista de Verificación intermedia de equipo pH, Temperatura oxígeno y cloro', version: 'Versión 07', vigencia: '13/08/2021', revision: '12/01/2026', colorTitulo: AZUL_TITULO, pie: true, terreno: true },
    verif_mau: { codigo: 'OI-FoMa-03', nombre: 'Lista de Verificación Muestreador Automático', version: 'Versión 06', vigencia: '18/07/2016', revision: '12/01/2026', colorTitulo: AZUL_TITULO, pie: true, titulo: 'FORMULARIO\nOPERACIONAL', area: 'Medio Ambiente', terreno: true },
    // Programa de mantención (programaMantencion.pdf.js): área Medio Ambiente, como el Word.
    programa_mantencion: { codigo: 'OI-FoGe-23', nombre: 'Programa Mantención y Calibración Externa de Equipos', version: 'Versión 01', vigencia: '20/06/2016', revision: '12/01/2026', colorTitulo: NEGRO, pie: false, area: 'Medio Ambiente' },
    lista_materiales: { codigo: 'OI-FoMa-19', nombre: 'Lista de Verificación Materiales y equipos de muestreo', version: 'Versión 00', vigencia: '02/05/2023', revision: '12/01/2026', colorTitulo: AZUL_TITULO, pie: true, titulo: 'FORMULARIO\nOPERACIONAL', area: 'Medio Ambiente', terreno: true },
};

// Ítems del OI-FoGe-42 con sus tres opciones, en el orden del formato.
export const ITEMS_RECEPCION = {
    caja: ['Sin problema', 'Con Golpe', 'No Aplica'],
    embalaje: ['Cumple', 'No Cumple', 'No Aplica'],
    manual: ['Con Manual', 'Sin Manual', 'No Aplica'],
    cable: ['Sí', 'No', 'No Aplica'],
    accesorios: ['Sí', 'No', 'No Aplica'],
    interruptor: ['Bueno', 'Malo', 'No Aplica'],
    comandos: ['Buena', 'Mala', 'No Aplica'],
    encendido: ['Enciende', 'No Enciende', 'No Aplica'],
};

const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];

const ymd = (v) => {
    if (!v) return null;
    if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
    const s = String(v).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
    return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
};

/** "2024-11-04" → "04-11-2024" (como en el formato). */
/** Fechas escritas como texto (encabezado del formulario, líneas del historial): «20/06/2016» → «20-06-2016». */
const conGuiones = (v) => String(v ?? '').replace(/\b(\d{2})\/(\d{2})\/(\d{4})\b/g, '$1-$2-$3');

export const fechaCorta = (v) => {
    const s = ymd(v);
    if (!s) return '';
    const [a, m, d] = s.split('-');
    return `${d}-${m}-${a}`;
};

/** "2024-07-17" → "17 DE JULIO 2024". */
export const fechaLarga = (v) => {
    const s = ymd(v);
    if (!s) return '';
    const [a, m, d] = s.split('-');
    return `${Number(d)} DE ${MESES[Number(m) - 1]} ${a}`;
};

const texto = (v) => (v === null || v === undefined ? '' : String(v).trim());

const nuevoDoc = (titulo, horizontal = false, tamano = 'A4') => {
    const doc = new PDFDocument({
        size: tamano,
        layout: horizontal ? 'landscape' : 'portrait',
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
        info: { Title: titulo, Author: 'ADL One' },
    });
    const chunks = [];
    const listo = new Promise((resolve, reject) => {
        doc.on('data', (c) => chunks.push(c));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);
    });
    return { doc, listo };
};

const rect = (doc, x, y, w, h, grosor = 0.7) => {
    doc.save().lineWidth(grosor).strokeColor(NEGRO).rect(x, y, w, h).stroke().restore();
};

/** Texto dentro de una caja, centrado vertical (y horizontal según `align`). */
const textoEnCaja = (doc, x, y, w, h, str, { size = 8, bold = false, align = 'center', color = NEGRO, pad = 4, valign = 'center', oblique = false } = {}) => {
    if (!str) return;
    const fuente = bold ? (oblique ? 'Helvetica-BoldOblique' : 'Helvetica-Bold') : (oblique ? 'Helvetica-Oblique' : 'Helvetica');
    doc.font(fuente).fontSize(size).fillColor(color);
    const alto = doc.heightOfString(String(str), { width: w - pad * 2, align });
    const yy = valign === 'top' ? y + pad : y + Math.max(1.5, (h - alto) / 2 + 0.5);
    doc.text(String(str), x + pad, yy, { width: w - pad * 2, align, lineGap: 0.5 });
};

/** Encabezado del formulario; devuelve la y donde termina. */
const encabezado = (doc, formato, x, y, w, enc) => {
    const f = FORMATOS[formato];
    // Versión, Fecha Vigencia y Fecha Revisión salen de Revisión documental; si no llegan, las del formulario.
    const e = typeof enc === 'string' ? { revision: enc } : (enc || {});
    const wLogo = w * 0.245;
    const wTit = w * 0.34;
    const wCol = (w - wLogo - wTit) / 2;
    // Los de terreno tienen el encabezado más bajo, como su Word (21 + 16 + 21 pt).
    const h = f.terreno ? 58 : 72;
    const xTit = x + wLogo;
    const xA = xTit + wTit;
    const xB = xA + wCol;
    // Doble línea exterior, como las tablas del Word.
    rect(doc, x - 2, y - 2, w + 4, h + 26 + 4, 0.6);
    rect(doc, x, y, wLogo, h);
    if (logoBuffer) doc.image(logoBuffer, x + 8, y + (f.terreno ? 6 : 10), { fit: [wLogo - 16, h - (f.terreno ? 12 : 20)], align: 'center', valign: 'center' });
    rect(doc, xTit, y, wTit, h);
    textoEnCaja(doc, xTit, y, wTit, h, f.titulo || 'FORMULARIO\nGENERAL DE GESTIÓN', { size: f.terreno ? 12.5 : 12, color: f.colorTitulo });
    const h1 = f.terreno ? 21 : 28;
    const h2 = f.terreno ? 16 : 18;
    const h3 = h - h1 - h2;
    rect(doc, xA, y, wCol, h1);
    rect(doc, xB, y, wCol, h1);
    const encCampo = (xx, yy, ww, hh, titulo, valor, negritaTitulo = true) => {
        doc.font(negritaTitulo ? 'Helvetica-Bold' : 'Helvetica').fontSize(7).fillColor(NEGRO).text(titulo, xx + 3, yy + 3, { width: ww - 6, lineBreak: false });
        doc.font('Helvetica').fontSize(7).text(f.terreno || f.barras ? String(valor ?? '') : conGuiones(valor), xx + 3, yy + 11, { width: ww - 6, lineGap: 0 });
    };
    encCampo(xA, y, wCol, h1, 'Área', f.area || 'Gestión de Calidad');
    encCampo(xB, y, wCol, h1, 'Unidad', f.terreno ? 'No aplica' : 'No Aplica');
    rect(doc, xA, y + h1, wCol * 2, h2);
    textoEnCaja(doc, xA, y + h1, wCol * 2, h2, e.version || f.version, { size: f.terreno ? 9 : 10, bold: !!f.terreno });
    rect(doc, xA, y + h1 + h2, wCol, h3);
    rect(doc, xB, y + h1 + h2, wCol, h3);
    encCampo(xA, y + h1 + h2, wCol, h3, 'Fecha Vigencia', e.vigencia || f.vigencia, formato === 'tecnica');
    encCampo(xB, y + h1 + h2, wCol, h3, 'Fecha Revisión', e.revision || f.revision, formato === 'tecnica');
    // Fila del código (el nombre, el de Revisión documental si llega).
    const nombreDoc = e.nombre || f.nombre;
    const yc = y + h + 4;
    rect(doc, x, yc, w, 20);
    doc.font('Helvetica').fontSize(9).fillColor(NEGRO);
    if (formato === 'entrega') {
        doc.text('CÓDIGO:', x, yc + 6, { width: w * 0.3, align: 'center', lineBreak: false });
        doc.text(`${f.codigo} (${nombreDoc})`, x + w * 0.3, yc + 6, { width: w * 0.7, align: 'center', lineBreak: false });
    } else if (formato === 'caudal') {
        doc.text('CODIGO', x + 25, yc + 6, { lineBreak: false });
        doc.text(`${f.codigo} (${nombreDoc})`, x + 149, yc + 6, { width: w - 155, height: 10, lineBreak: false, ellipsis: true });
    } else if (f.terreno) {
        // Los formularios de terreno (OI-FoGe-26, OI-FoMa-03 y OI-FoMa-19) escriben «CODIGO:» junto al código.
        doc.text(`CODIGO:  ${f.codigo} (${nombreDoc})`, x + 8, yc + 6, { width: w - 16, height: 10, align: 'center', lineBreak: false, ellipsis: true });
    } else if (formato === 'recepcion') {
        doc.text('CÓDIGO:', x + 3, yc + 6, { lineBreak: false });
        doc.text(`${f.codigo}(${nombreDoc})`, x + 52, yc + 6, { width: w - 56, height: 10, lineBreak: false, ellipsis: true });
    } else {
        doc.text(formato === 'historial' ? 'CODIGO' : 'CÓDIGO       :', x + 8, yc + 6, { lineBreak: false });
        doc.text(`${f.codigo} (${nombreDoc})`, x + (formato === 'historial' ? w * 0.29 : 95), yc + 6, { lineBreak: false });
    }
    return yc + 20;
};

const pie = (doc, formato) => {
    const f = FORMATOS[formato];
    if (!f.pie) return;
    // Los de terreno llevan el pie más grande, como su Word.
    const w = doc.page.width * (f.terreno ? 0.72 : 0.78);
    const x = (doc.page.width - w) / 2;
    doc.font('Helvetica').fontSize(f.terreno ? 8.5 : 7).fillColor(NEGRO)
        .text(PIE_CONTROLADO, x, doc.page.height - (f.terreno ? 76 : 58), { width: w, align: 'center', lineGap: 0.5 });
};

/**
 * Caja con pares "ETIQUETA: valor" uno debajo del otro (todo en negrita, como
 * el formato). Devuelve la altura que necesita si `medir` es true.
 */
const caja = (doc, x, y, w, h, pares, { size = 8.5, medir = false, gap = 7, grande = null } = {}) => {
    const pad = 5;
    let alto = pad;
    const lineas = [];
    for (const [et, val] of pares) {
        if (et === null) continue;
        const str = val ? `${et} ${val}` : et;
        doc.font('Helvetica-Bold').fontSize(size);
        const hh = doc.heightOfString(str, { width: w - pad * 2, lineGap: 1 });
        lineas.push({ str, y: alto, hh });
        alto += hh + gap;
    }
    if (grande) {
        doc.font('Helvetica-Bold').fontSize(grande.size);
        alto += doc.heightOfString(grande.texto, { width: w - pad * 2 }) + gap;
    }
    alto = alto - gap + pad;
    if (medir) return alto;
    rect(doc, x, y, w, h);
    for (const l of lineas) {
        doc.font('Helvetica-Bold').fontSize(size).fillColor(NEGRO).text(l.str, x + pad, y + l.y, { width: w - pad * 2, lineGap: 1 });
    }
    if (grande) {
        const yy = lineas.length ? y + lineas[lineas.length - 1].y + lineas[lineas.length - 1].hh + 6 : y + pad;
        doc.font('Helvetica-Bold').fontSize(grande.size).text(grande.texto, x + pad, yy, { width: w - pad * 2, align: 'center' });
    }
    return h;
};

/** Fila de cajas con la misma altura (la mayor que pidan, mínimo `min`). */
const filaCajas = (doc, x, y, columnas, { min = 30, size } = {}) => {
    let xx = x;
    const alto = Math.max(min, ...columnas.map((c) => caja(doc, 0, 0, c.w, 0, c.pares, { size, medir: true, grande: c.grande })));
    for (const c of columnas) {
        caja(doc, xx, y, c.w, alto, c.pares, { size, grande: c.grande });
        xx += c.w;
    }
    return y + alto;
};

/**
 * Recorta el margen vacío de una firma PNG (transparente o blanco) para que, al encajarla en la caja, el trazo ocupe
 * el espacio y no quede diminuto: las firmas hechas en pantalla o en el celular traen mucho lienzo vacío alrededor.
 * Deja un margen pequeño proporcional al trazo. Si no es PNG o no se puede leer, devuelve la imagen tal cual.
 */
const recortarFirma = (buffer) => {
    try {
        if (!buffer || buffer.length < 8 || buffer.readUInt32BE(0) !== 0x89504e47) return buffer;
        const png = PNG.sync.read(buffer);
        const { width: W, height: H, data } = png;
        // Tinta: pixel visible y no casi blanco. Se cuenta por columna y por fila para ignorar puntitos sueltos en los
        // bordes (un toque accidental): se descarta hasta el 0,4 % de la tinta de cada lado.
        const cols = new Uint32Array(W);
        const filas = new Uint32Array(H);
        let total = 0;
        for (let yy = 0; yy < H; yy++) {
            for (let xx = 0; xx < W; xx++) {
                const i = (yy * W + xx) * 4;
                if (data[i + 3] > 24 && (data[i] < 235 || data[i + 1] < 235 || data[i + 2] < 235)) { cols[xx]++; filas[yy]++; total++; }
            }
        }
        if (!total) return buffer; // sin trazo
        const corte = total * 0.004;
        const desde = (arr) => { let c = 0; for (let i = 0; i < arr.length; i++) { c += arr[i]; if (c > corte) return i; } return 0; };
        const hasta = (arr) => { let c = 0; for (let i = arr.length - 1; i >= 0; i--) { c += arr[i]; if (c > corte) return i; } return arr.length - 1; };
        let x0 = desde(cols), x1 = hasta(cols), y0 = desde(filas), y1 = hasta(filas);
        const margen = Math.max(2, Math.round(Math.max(x1 - x0, y1 - y0) * 0.04));
        x0 = Math.max(0, x0 - margen); y0 = Math.max(0, y0 - margen);
        x1 = Math.min(W - 1, x1 + margen); y1 = Math.min(H - 1, y1 + margen);
        const w = x1 - x0 + 1, h = y1 - y0 + 1;
        if (w >= W * 0.95 && h >= H * 0.95) return buffer; // ya viene ajustada
        const out = new PNG({ width: w, height: h });
        PNG.bitblt(png, out, x0, y0, w, h, 0, 0);
        return PNG.sync.write(out);
    } catch {
        return buffer;
    }
};

/** Dibuja una firma (Buffer) ajustada a la caja (sin su margen vacío); si es inválida, no dibuja nada. */
const dibujarFirma = (doc, firma, x, y, w, h) => {
    if (!firma || w <= 0 || h <= 0) return;
    try {
        doc.image(recortarFirma(firma), x, y, { fit: [w, h], align: 'center', valign: 'center' });
    } catch (e) {
        logger.warn('Firma inválida en el formulario: ' + e.message);
    }
};

const imagenFirma = (dataUrl) => (dataUrl && String(dataUrl).startsWith('data:image')
    ? Buffer.from(String(dataUrl).split(',')[1], 'base64') : null);

// ─── OI-FoGe-22 · Ficha Técnica de Equipos ─────────────────────────────────

/**
 * @param d {
 *   nombre, marca, modelo, serie, codigo, frecuencia_calibracion, frecuencia_mantencion,
 *   fecha_adquisicion, fecha_baja, observaciones, autorizacion_uso: string[],
 *   registros: [{ fecha_calibracion, fecha_mantencion, institucion, certificado,
 *                 proxima_calibracion, proxima_mantencion, firma, observaciones }]
 * }
 */
export const pdfFichaTecnica = (d) => {
    const { doc, listo } = nuevoDoc(`OI-FoGe-22 ${d.codigo || ''}`, true);
    const X = 34;
    const W = doc.page.width - 68;
    const xEnc = X + W * 0.08;
    const wEnc = W * 0.84;
    const limite = doc.page.height - 72;

    // Tabla de registros: anchos del Word (141 · 137 · 139 · 138 · 140 · 138 · 89 · 179).
    const anchos = [141, 137, 139, 138, 140, 138, 89, 179];
    const total = anchos.reduce((a, b) => a + b, 0);
    const cols = anchos.map((a) => (a / total) * W);
    const titulos = ['FECHA\nCALIBRACIÓN', 'FECHA\nMANTENCIÓN', 'INSTITUCIÓN', 'CERTIFICADO\n/INFORME', 'PRÓXIMA\nCALIBRACIÓN', 'PRÓXIMA\nMANTENCIÓN', 'FIRMA', 'OBSERVACIONES'];

    const cabeceraTabla = (y) => {
        let xx = X;
        titulos.forEach((t, i) => {
            rect(doc, xx, y, cols[i], 28);
            textoEnCaja(doc, xx, y, cols[i], 28, t, { size: 8, bold: true, pad: 2 });
            xx += cols[i];
        });
        return y + 28;
    };

    let y = encabezado(doc, 'tecnica', xEnc, 36, wEnc, d.encabezado || d.revision) + 26;

    // Datos del equipo.
    const w1 = W * 0.305;
    const w2 = W * 0.305;
    const w3 = W - w1 - w2;
    y = filaCajas(doc, X, y, [
        { w: w1, pares: [['NOMBRE EQUIPO:', texto(d.nombre)], ['MARCA:', texto(d.marca)]] },
        { w: w2, pares: [['MODELO:', texto(d.modelo)], ['SERIE:', texto(d.serie)]] },
        { w: w3, pares: [['CÓDIGO INTERNO:', texto(d.codigo)]] },
    ], { min: 36 });
    const wIzq = W * 0.465;
    y = filaCajas(doc, X, y, [
        { w: wIzq, pares: [['FRECUENCIA DE CALIBRACIÓN:', texto(d.frecuencia_calibracion)], ['FRECUENCIA DE MANTENCIÓN:', texto(d.frecuencia_mantencion)]] },
        { w: W - wIzq, pares: [['FECHA DE ADQUISICIÓN:', fechaCorta(d.fecha_adquisicion) || texto(d.fecha_adquisicion)], ['FECHA DE BAJA:', fechaCorta(d.fecha_baja) || '-------']] },
    ], { min: 32 });
    const autorizados = (d.autorizacion_uso || []).map(texto).filter(Boolean);
    y = filaCajas(doc, X, y, [
        { w: wIzq, pares: [['OBSERVACIONES:', ''], [texto(d.observaciones) || null, '']] },
        { w: W - wIzq, pares: [['AUTORIZACIÓN DE USO:', ''], ...autorizados.map((a) => [`•  ${a}`, ''])] },
    ], { min: 40 });

    y += 22;
    y = cabeceraTabla(y);

    const registros = d.registros || [];
    // El formato trae 3 filas en blanco; si hay menos registros se completan.
    const filas = [...registros];
    while (filas.length < 3) filas.push({});

    for (const r of filas) {
        const celdas = [
            fechaCorta(r.fecha_calibracion), fechaCorta(r.fecha_mantencion), texto(r.institucion), texto(r.certificado),
            fechaCorta(r.proxima_calibracion), fechaCorta(r.proxima_mantencion), '', texto(r.observaciones),
        ];
        // Celda FIRMA: las firmas elegidas, una sobre otra (imagen o, si no hay, el nombre).
        const firmas = (Array.isArray(r.firmas_celda)
            ? r.firmas_celda.map((f) => ({ img: imagenFirma(f.img), nombre: texto(f.nombre) }))
            : [
                { img: imagenFirma(r.firma_registra || r.firma), nombre: texto(r.nombre_registra || r.firmante) },
                { img: imagenFirma(r.firma_valida), nombre: texto(r.nombre_valida) },
            ]).filter((f) => f.img || f.nombre);
        doc.font('Helvetica').fontSize(7.5);
        // Cada firma lleva debajo el nombre de su dueño: necesita su propio alto.
        const ALTO_FIRMA = 30;
        const alto = Math.max(firmas.length ? ALTO_FIRMA * firmas.length : 24, ...celdas.map((c, i) => (c ? doc.heightOfString(c, { width: cols[i] - 6, lineGap: 0.5 }) + 8 : 0)));
        if (y + alto > limite) {
            pie(doc, 'tecnica');
            doc.addPage();
            y = encabezado(doc, 'tecnica', xEnc, 36, wEnc, d.encabezado || d.revision) + 20;
            y = cabeceraTabla(y);
        }
        let xx = X;
        celdas.forEach((c, i) => {
            rect(doc, xx, y, cols[i], alto);
            textoEnCaja(doc, xx, y, cols[i], alto, c, { size: 7.5, pad: 3, align: i === 7 ? 'left' : 'center' });
            if (i === 6 && firmas.length) {
                const hF = alto / firmas.length;
                firmas.forEach((f, k) => {
                    const yF = y + hF * k;
                    const hNombre = f.img && f.nombre ? 7 : 0;
                    let dibujada = false;
                    if (f.img) {
                        try {
                            doc.image(f.img, xx + 3, yF + 1.5, { fit: [cols[i] - 6, hF - 3 - hNombre], align: 'center', valign: 'center' });
                            dibujada = true;
                        } catch (e) {
                            logger.warn('Firma inválida en la ficha técnica: ' + e.message);
                        }
                    }
                    if (dibujada && f.nombre) {
                        // De quién es la firma, debajo de ella.
                        doc.font('Helvetica').fontSize(5).fillColor(NEGRO)
                            .text(f.nombre, xx + 1, yF + hF - hNombre - 0.5, { width: cols[i] - 2, height: hNombre, align: 'center', lineBreak: false, ellipsis: true });
                    } else if (!dibujada) {
                        textoEnCaja(doc, xx, yF, cols[i], hF, f.nombre, { size: 6.5, pad: 2 });
                    }
                    // Línea suave entre firmas.
                    if (k > 0) doc.save().lineWidth(0.3).strokeColor('#bbbbbb').moveTo(xx + 4, yF).lineTo(xx + cols[i] - 4, yF).stroke().restore();
                });
            }
            xx += cols[i];
        });
        y += alto;
    }

    pie(doc, 'tecnica');
    doc.end();
    return listo;
};

// ─── OI-FoGe-24 · Historial de Equipo ──────────────────────────────────────

/**
 * @param d { codigo, nombre, anio, lineas: [{ fecha: 'dd/mm/aaaa', texto }] }
 */
export const pdfHistorial = (d) => {
    const { doc, listo } = nuevoDoc(`OI-FoGe-24 ${d.codigo || ''} ${d.anio || ''}`);
    const xEnc = 50;
    const wEnc = doc.page.width - 100;
    const X = 75;
    const W = doc.page.width - 150;
    const wFecha = W * 0.206;
    const wObs = W - wFecha;
    const FILAS_HOJA = 15;
    const hFila = 37;
    const limite = doc.page.height - 80;

    const lineas = d.lineas || [];
    let i = 0;
    let hoja = 0;
    do {
        if (hoja > 0) {
            pie(doc, 'historial');
            doc.addPage();
        }
        let y = encabezado(doc, 'historial', xEnc, 34, wEnc, d.encabezado || d.revision) + 16;
        // Sin la línea «EQUIPO / CÓDIGO INTERNO / AÑO» sobre la tabla: el documento impreso no la lleva.
        y += 4;
        rect(doc, X, y, wFecha, 30);
        rect(doc, X + wFecha, y, wObs, 30);
        textoEnCaja(doc, X, y, wFecha, 30, 'FECHA', { size: 9, bold: true, valign: 'top' });
        textoEnCaja(doc, X + wFecha, y, wObs, 30, 'OBSERVACIÓN', { size: 9, bold: true, valign: 'top' });
        y += 30;
        let enHoja = 0;
        // Las líneas del año; la hoja se completa con filas en blanco como el formato.
        while ((i < lineas.length || enHoja < FILAS_HOJA) && enHoja < 60) {
            const l = lineas[i];
            doc.font('Helvetica').fontSize(8.5);
            const alto = l ? Math.max(hFila, doc.heightOfString(texto(l.texto), { width: wObs - 10, lineGap: 0.5 }) + 10) : hFila;
            if (y + alto > limite) break;
            rect(doc, X, y, wFecha, alto);
            rect(doc, X + wFecha, y, wObs, alto);
            if (l) {
                textoEnCaja(doc, X, y, wFecha, alto, conGuiones(l.fecha), { size: 8.5 });
                textoEnCaja(doc, X + wFecha, y, wObs, alto, texto(l.texto), { size: 8.5, align: 'left', pad: 5 });
                i += 1;
            }
            y += alto;
            enHoja += 1;
        }
        hoja += 1;
    } while (i < lineas.length);

    pie(doc, 'historial');
    doc.end();
    return listo;
};

// ─── OI-FoGe-36 · Ficha Entrega de Equipo ──────────────────────────────────

/**
 * @param d { nombre, marca, modelo, serie, codigo, proveedor, n_factura, fecha_factura,
 *   valor, frecuencia_mantencion, fecha_adquisicion, area, seccion, responsable_equipo,
 *   fecha_recepcion, observaciones, responsable_entrega, responsable_area, fecha_entrega, fecha_area }
 */
export const pdfEntrega = (d) => {
    const { doc, listo } = nuevoDoc(`OI-FoGe-36 ${d.codigo || ''}`);
    const X = 50;
    const W = doc.page.width - 100;
    const NI = 'N/I';
    const may = (v, def = NI) => (texto(v) ? texto(v).toUpperCase() : def);

    let y = encabezado(doc, 'entrega', X + W * 0.06, 42, W * 0.88, d.encabezado || d.revision) + 22;

    // Aviso de responsabilidad.
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(NEGRO);
    doc.text('IMPORTANTE', X, y, { continued: true, underline: true })
        .font('Helvetica-BoldOblique').text(':” El equipo que a continuación se detalla, es de exclusiva responsabilidad de quién lo recibe. En caso de pérdida, robo o cualquier daño que sufra el equipo, la Empresa está facultada para realizar el descuento correspondiente en su remuneración y/o finiquito, según lo estipulado en Anexo de Contrato.', { underline: false, width: W, lineGap: 0.5 });
    y = doc.y + 14;

    const c1 = W * 0.341;
    const c2 = W * 0.346;
    const c3 = W - c1 - c2;
    const mitad = W * 0.49;
    y = filaCajas(doc, X, y, [
        { w: c1, pares: [['NOMBRE EQUIPO:', may(d.nombre)], ['MARCA:', may(d.marca)]] },
        { w: c2, pares: [['MODELO:', may(d.modelo)], ['SERIE:', may(d.serie)]] },
        { w: c3, pares: [['CÓDIGO INTERNO:', '']], grande: { texto: texto(d.codigo) || NI, size: 13 } },
    ], { min: 58, size: 9 });
    y = filaCajas(doc, X, y, [
        { w: mitad, pares: [['PROVEEDOR:', may(d.proveedor)]] },
        { w: W - mitad, pares: [['N° DE FACTURA:', may(d.n_factura)], ['FECHA FACTURA:', fechaCorta(d.fecha_factura) || may(d.fecha_factura)], ['VALOR:', may(d.valor)]] },
    ], { min: 56, size: 9 });
    y = filaCajas(doc, X, y, [
        { w: mitad, pares: [['FRECUENCIA DE MANTENCIÓN:', may(d.frecuencia_mantencion, 'NO APLICA')]] },
        { w: W - mitad, pares: [['FECHA DE ADQUISICIÓN:', fechaCorta(d.fecha_adquisicion) || may(d.fecha_adquisicion)]] },
    ], { min: 38, size: 9 });
    y = filaCajas(doc, X, y, [
        { w: mitad, pares: [['ÁREA:', may(d.area, 'MEDIO AMBIENTE')]] },
        { w: W - mitad, pares: [['SECCIÓN/UNIDAD:', may(d.seccion, 'NO APLICA')]] },
    ], { min: 24, size: 9 });
    const yResponsable = y;
    y = filaCajas(doc, X, y, [
        { w: c1, pares: [['RESPONSABLE DEL EQUIPO:', ''], [may(d.responsable_equipo, ' '), '']] },
        { w: c2, pares: [['FIRMA:', '']] },
        { w: c3, pares: [['FECHA RECEPCIÓN:', ''], [fechaCorta(d.fecha_recepcion) || ' ', '']] },
    ], { min: d.firma_equipo ? 66 : 50, size: 9 });
    // Firma de quien recibe: ocupa la casilla FIRMA bajo su rótulo (con firma, la fila es más alta para que se lea).
    dibujarFirma(doc, imagenFirma(d.firma_equipo), X + c1 + 6, yResponsable + 14, c2 - 12, y - yResponsable - 17);

    // Observaciones.
    y += 12;
    doc.font('Helvetica-Bold').fontSize(9);
    const obs = texto(d.observaciones);
    const hObs = Math.max(62, 26 + (obs ? doc.heightOfString(obs, { width: W - 10, lineGap: 1 }) : 0) + 8);
    rect(doc, X, y, W, hObs);
    doc.font('Helvetica-Bold').fontSize(9).fillColor(NEGRO).text('OBSERVACIONES:', X + 5, y + 6);
    if (obs) doc.text(obs, X + 5, y + 24, { width: W - 10, lineGap: 1 });
    y += hObs;

    // Firmas. Van abajo; si las observaciones son largas, se corren.
    const yFirmas = Math.max(y + 90, doc.page.height - 250);
    const wLinea = W * 0.38;
    const firmaBloque = (xx, nombre, rol, etiquetaFecha, fecha, firma) => {
        // La firma va sobre el nombre, apoyada en la línea.
        dibujarFirma(doc, imagenFirma(firma), xx + wLinea * 0.15, yFirmas - 60, wLinea * 0.7, 42);
        if (texto(nombre)) {
            doc.font('Helvetica').fontSize(8.5).text(texto(nombre).toUpperCase(), xx, yFirmas - 13, { width: wLinea, align: 'center', lineBreak: false });
        }
        doc.save().lineWidth(0.7).moveTo(xx, yFirmas).lineTo(xx + wLinea, yFirmas).stroke().restore();
        doc.font('Helvetica-Bold').fontSize(7.5).text(`Nombre y Firma\n${rol}`, xx, yFirmas + 3, { width: wLinea, align: 'center' });
        doc.font('Helvetica-Bold').fontSize(7.5).text(`${etiquetaFecha}: ${fechaLarga(fecha)}`, xx, yFirmas + 34, { width: wLinea, align: 'center', lineBreak: false });
    };
    firmaBloque(X + 4, d.responsable_entrega, 'Responsable de Entrega', 'Fecha de entrega', d.fecha_entrega, d.firma_entrega);
    // Enviada a firmar y sin la firma del área, su fecha queda en blanco (area_por_firmar).
    firmaBloque(X + W - wLinea - 4, d.responsable_area, 'Responsable de Área', 'Fecha', d.fecha_area || (d.area_por_firmar ? '' : d.fecha_entrega), d.firma_area);

    doc.end();
    return listo;
};

// ─── OI-FoGe-42 · Recepción, Puesta en Marcha y Verificación de Equipo ─────

/**
 * @param d { nombre, codigo, marca, modelo, serie, fecha,
 *   recepcion, puesta_marcha, verificacion (bool: qué se está registrando),
 *   caja, embalaje, manual, cable, accesorios, interruptor, comandos, encendido
 *     (la opción elegida, ver ITEMS_RECEPCION),
 *   otros, estado_recepcion, funcionamiento, patron_referencia, observaciones,
 *   firma_recepcion, firma_calidad (nombres, opcionales) }
 */
export const pdfRecepcion = (d) => {
    const { doc, listo } = nuevoDoc(`OI-FoGe-42 ${d.codigo || ''}`);
    let y = encabezado(doc, 'recepcion', 84, 30, 430, d.encabezado || d.revision) + 18;
    const X = 88;
    const W = 422;

    doc.font('Helvetica-Bold').fontSize(10).fillColor(NEGRO)
        .text('RECEPCIÓN, PUESTA EN MARCHA Y VERIFICACIÓN DE EQUIPO', X, y, { width: W, align: 'center' });
    y += 34;

    // Datos del equipo: "Etiqueta  :  ______" en dos columnas.
    const campo = (xx, yy, etiqueta, valor, wLinea) => {
        doc.font('Helvetica').fontSize(9).fillColor(NEGRO).text(etiqueta, xx, yy, { lineBreak: false });
        doc.text(':', xx + 50, yy, { lineBreak: false });
        doc.save().lineWidth(0.6).moveTo(xx + 60, yy + 11).lineTo(xx + 60 + wLinea, yy + 11).stroke().restore();
        if (valor) doc.font('Helvetica').fontSize(8.5).text(valor, xx + 63, yy + 1, { width: wLinea - 4, height: 10, lineBreak: false, ellipsis: true });
    };
    const filasDatos = [
        ['Equipo', texto(d.nombre), 'Cód. Interno', texto(d.codigo)],
        ['Marca', texto(d.marca), 'Modelo', texto(d.modelo)],
        ['Serie', texto(d.serie), 'Fecha', fechaCorta(d.fecha)],
    ];
    for (const [e1, v1, e2, v2] of filasDatos) {
        campo(X, y, e1, v1, 150);
        doc.font('Helvetica').fontSize(9).text(e2, X + 225, y, { lineBreak: false });
        doc.text(':', X + 295, y, { lineBreak: false });
        doc.save().lineWidth(0.6).moveTo(X + 302, y + 11).lineTo(X + W, y + 11).stroke().restore();
        if (v2) doc.font('Helvetica').fontSize(8.5).text(v2, X + 305, y + 1, { width: W - 306, height: 10, lineBreak: false, ellipsis: true });
        y += 17;
    }
    y += 6;

    // Qué se registra: Recepción [ ]  Puesta en Marcha [ ]  Verificación [ ]
    const marca = (xx, yy, w, h, on) => {
        if (on) textoEnCaja(doc, xx, yy, w, h, 'X', { size: 9, bold: true, pad: 0 });
    };
    const tipos = [['Recepción', d.recepcion, X + 50], ['Puesta en Marcha', d.puesta_marcha, X + 168], ['Verificación', d.verificacion, X + 305]];
    for (const [et, on, xx] of tipos) {
        doc.font('Helvetica').fontSize(9).fillColor(NEGRO);
        const wt = doc.widthOfString(et);
        doc.text(et, xx, y + 5, { lineBreak: false });
        rect(doc, xx + wt + 8, y, 18, 18);
        marca(xx + wt + 8, y, 18, 18, !!on);
    }
    y += 32;

    // Tablas de opciones: etiqueta · (opción, casilla) × 3.
    const H = 13;
    const fr = [0.355, 0.17, 0.045, 0.17, 0.045, 0.17, 0.045];
    const cols = fr.map((f) => f * W);
    const titulo = (yy, t) => {
        rect(doc, X, yy, W, H + 1);
        doc.font('Helvetica-Bold').fontSize(8.5).fillColor(NEGRO).text(t, X + 4, yy + 3.5, { lineBreak: false });
        return yy + H + 1;
    };
    const filaOpciones = (yy, etiqueta, clave) => {
        const opciones = ITEMS_RECEPCION[clave];
        const elegida = texto(d[clave]);
        let xx = X;
        const celdas = [etiqueta, opciones[0], '', opciones[1], '', opciones[2], ''];
        celdas.forEach((c, i) => {
            rect(doc, xx, yy, cols[i], H);
            if (c) doc.font('Helvetica').fontSize(8).fillColor(NEGRO).text(c, xx + 4, yy + 3, { width: cols[i] - 6, lineBreak: false });
            if (i % 2 === 0 && i > 0) marca(xx, yy, cols[i], H, elegida === opciones[i / 2 - 1]);
            xx += cols[i];
        });
        return yy + H;
    };
    const filaTexto = (yy, etiqueta, valor, wEt = cols[0]) => {
        doc.font('Helvetica').fontSize(8);
        const v = texto(valor);
        const alto = Math.max(H, v ? doc.heightOfString(v, { width: W - wEt - 8 }) + 5 : 0);
        rect(doc, X, yy, wEt, alto);
        rect(doc, X + wEt, yy, W - wEt, alto);
        doc.fillColor(NEGRO).text(etiqueta, X + 4, yy + 3, { width: wEt - 6, lineBreak: false });
        if (v) doc.text(v, X + wEt + 4, yy + 3, { width: W - wEt - 8 });
        return yy + alto;
    };
    // Bloque de texto libre debajo de su título (Estado Recepción, Observaciones).
    const bloqueTexto = (yy, valor, min) => {
        doc.font('Helvetica').fontSize(8);
        const v = texto(valor);
        const alto = Math.max(min, v ? doc.heightOfString(v, { width: W - 8, lineGap: 0.5 }) + 7 : 0);
        rect(doc, X, yy, W, alto);
        if (v) doc.fillColor(NEGRO).text(v, X + 4, yy + 3.5, { width: W - 8, lineGap: 0.5 });
        return yy + alto;
    };

    y = titulo(y, 'Recepción de Equipo');
    y = filaOpciones(y, 'Condición de caja', 'caja');
    y = filaOpciones(y, 'Condición de embalaje', 'embalaje');
    y += 13;

    y = titulo(y, 'Contenido Caja');
    y = filaOpciones(y, 'Contiene Manual', 'manual');
    y = filaOpciones(y, 'Contiene Cable Alimentación', 'cable');
    y = filaOpciones(y, 'Contiene Accesorios', 'accesorios');
    y = filaTexto(y, 'Otros', d.otros);
    y += 13;

    y = titulo(y, 'Puesta en Marcha');
    y = filaOpciones(y, 'Condición interruptor', 'interruptor');
    y = filaOpciones(y, 'Condición de comandos', 'comandos');
    y = filaOpciones(y, 'Encendido', 'encendido');
    rect(doc, X, y, W, H);
    doc.font('Helvetica').fontSize(8).fillColor(NEGRO).text('Estado Recepción', X + 4, y + 3, { lineBreak: false });
    y = bloqueTexto(y + H, d.estado_recepcion, 16);
    y += 13;

    y = titulo(y, 'Verificación');
    y = filaTexto(y, 'Funcionamiento', d.funcionamiento, W * 0.33);
    y = filaTexto(y, 'Con Patrón de Referencia', d.patron_referencia, W * 0.33);
    y += 13;

    y = titulo(y, 'Observaciones');
    y = bloqueTexto(y, d.observaciones, 22);

    // Firmas.
    // Firma (imagen) sobre el nombre, y el nombre sobre la línea.
    const yFirmas = Math.min(y + 80, doc.page.height - 90);
    const wLinea = W * 0.39;
    const firma = (xx, nombre, rol, imagen) => {
        dibujarFirma(doc, imagenFirma(imagen), xx + wLinea * 0.15, yFirmas - 56, wLinea * 0.7, 42);
        if (texto(nombre)) {
            doc.font('Helvetica').fontSize(8.5).fillColor(NEGRO).text(texto(nombre), xx, yFirmas - 12, { width: wLinea, align: 'center', lineBreak: false });
        }
        doc.save().lineWidth(0.7).moveTo(xx, yFirmas).lineTo(xx + wLinea, yFirmas).stroke().restore();
        doc.font('Helvetica-Bold').fontSize(9).fillColor(NEGRO).text(rol, xx, yFirmas + 4, { width: wLinea, align: 'center' });
    };
    firma(X + 4, d.firma_recepcion, 'Firma Recepción Área\nTécnica Medio Ambiente', d.imagen_firma_recepcion);
    firma(X + W - wLinea, d.firma_calidad, 'Firma Área Gestión de\nCalidad', d.imagen_firma_calidad);

    doc.font('Helvetica').fontSize(8).text('Página 1 de 1', X, doc.page.height - 60, { width: W, align: 'right', lineBreak: false });

    doc.end();
    return listo;
};

// ─── OI-FoGe-30 · Verificación Intermedia Sonda Caudal ─────────────────────

/** Números con coma decimal, como en los formularios. */
const numero = (v, dec = 2) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v))
    ? '' : Number(v).toLocaleString('es-CL', { minimumFractionDigits: 0, maximumFractionDigits: dec }));

/**
 * @param d { codigo, nombre, sede, fecha_verificacion, fecha_proxima, equipo_referencia, caudal_referencia, unidad,
 *   lecturas: number[], caudal_promedio, desviacion_pct, indice, grado, cumple, observacion,
 *   nombre_vobo, firma_vobo (data URL), encabezado }
 */
// Calibri, la fuente del cuerpo del Word del OI-FoGe-30; si el servidor no la tiene, Helvetica.
const DIR_FUENTES = path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts');
const registrarCalibri = (doc) => {
    const nombres = {};
    for (const [estilo, archivo, respaldo] of [['normal', 'calibri.ttf', 'Helvetica'], ['bold', 'calibrib.ttf', 'Helvetica-Bold'], ['italic', 'calibrii.ttf', 'Helvetica-Oblique']]) {
        const ruta = path.join(DIR_FUENTES, archivo);
        if (fs.existsSync(ruta)) { doc.registerFont(`Cal-${estilo}`, ruta); nombres[estilo] = `Cal-${estilo}`; } else nombres[estilo] = respaldo;
    }
    return nombres;
};

/**
 * Réplica del Word OI-FoGe-30 v01 (carta horizontal): recuadro «Verificación Caudal Semestral (+/- 10%)» con los
 * campos sobre líneas, tabla de lecturas «Caudal equipo», tabla del índice de correlación y V°B°.
 * @param d { codigo, nombre, sede, fecha_verificacion, fecha_proxima, equipo_referencia, caudal_referencia, unidad,
 *   lecturas: number[], caudal_promedio, desviacion_pct, indice, grado, cumple, observacion,
 *   nombre_vobo, firma_vobo (data URL), encabezado }
 */
export const pdfCaudal = (d) => {
    const { doc, listo } = nuevoDoc(`OI-FoGe-30 ${d.codigo || ''}`, true, 'LETTER');
    const cal = registrarCalibri(doc);
    const esc = (str, x, y, { size = 9.5, estilo = 'normal', width, align = 'left', subrayado = false } = {}) => {
        doc.font(cal[estilo]).fontSize(size).fillColor(NEGRO).text(String(str ?? ''), x, y, { width, align, lineBreak: !!width });
        // Subrayado a mano: la opción underline de pdfkit falla sin ancho de línea.
        if (subrayado) doc.save().lineWidth(0.5).strokeColor(NEGRO).moveTo(x, y + size + 0.5).lineTo(x + doc.widthOfString(String(str ?? '')), y + size + 0.5).stroke().restore();
    };
    const linea = (x1, x2, y) => doc.save().lineWidth(0.6).strokeColor(NEGRO).moveTo(x1, y).lineTo(x2, y).stroke().restore();
    /** «Etiqueta :____» con el valor escrito sobre la línea. */
    const campo = (etiqueta, valor, x, y, xFin) => {
        esc(etiqueta, x, y);
        const xIni = x + doc.widthOfString(etiqueta) + 1;
        linea(xIni, xFin, y + 10);
        if (texto(valor)) esc(texto(valor), xIni + 3, y, { width: xFin - xIni - 3 });
    };
    const celdaC = (x, y, w, h, str, { size = 9.5, estilo = 'normal', align = 'center', valign = 'center' } = {}) => {
        rect(doc, x, y, w, h, 0.6);
        if (!texto(str)) return;
        doc.font(cal[estilo]).fontSize(size);
        const alto = doc.heightOfString(String(str), { width: w - 6, align });
        const yy = valign === 'bottom' ? y + h - alto - 2 : valign === 'top' ? y + 2 : y + (h - alto) / 2 + 0.5;
        esc(str, x + 3, yy, { size, estilo, width: w - 6, align });
    };
    const unidad = texto(d.unidad);
    const conUnidad = (v, dec) => (v === null || v === undefined || v === '' ? '' : `${numero(v, dec)}${unidad ? ` ${unidad}` : ''}`);

    encabezado(doc, 'caudal', 146, 14, 500, d.encabezado);
    doc.font('Helvetica-Oblique').fontSize(8.5).fillColor(NEGRO)
        .text('La copia original administrada por Gestión de Calidad posee las firmas correspondientes.', 0, 134, { width: doc.page.width, align: 'center' });

    // Verificación Caudal Semestral (+/- 10%).
    doc.font('Helvetica-Bold').fontSize(8.5).text('Verificación Caudal  Semestral (+/- 10%)', 114, 172, { lineBreak: false });
    rect(doc, 71, 185, 595, 58, 0.6);
    const fechaBarra = (v) => fechaCorta(v).replace(/-/g, '/');
    campo('Fecha Verificación :', fechaBarra(d.fecha_verificacion), 75, 189, 304);
    campo('Fecha Próxima Verificación:', fechaBarra(d.fecha_proxima), 365, 189, 614);
    campo('Caudal referencia :', conUnidad(d.caudal_referencia, 4), 75, 208, 306);
    campo('Equipo referencia :', texto(d.equipo_referencia), 75, 227, 306);
    // El Word no trae dónde anotar la sonda; va en el espacio libre del recuadro para que la hoja la identifique.
    campo('Sonda verificada :', [texto(d.codigo), d.sede ? `Sede ${d.sede}` : ''].filter(Boolean).join(' · '), 365, 208, 614);

    // Caudal equipo (10 lecturas) y caudal promedio / % desviación.
    const cols = [71, 175, 237, 298, 361, 409, 478, 522, 569, 618, 666, 715];
    const lect = Array.isArray(d.lecturas) ? d.lecturas : [];
    celdaC(cols[0], 254, cols[1] - cols[0], 20, `Caudal equipo${unidad ? ` (${unidad})` : ''}`, { estilo: 'bold', size: 9, valign: 'bottom' });
    for (let i = 0; i < 10; i++) {
        celdaC(cols[i + 1], 254, cols[i + 2] - cols[i + 1], 20, lect[i] !== undefined && lect[i] !== null ? numero(lect[i], 3) : '', { size: 9 });
    }
    celdaC(71, 274, 104, 20, 'Caudal promedio');
    celdaC(175, 274, 186, 20, conUnidad(d.caudal_promedio, 3));
    celdaC(361, 274, 48, 20, '');
    celdaC(409, 274, 69, 20, '% Desviación:', { align: 'left' });
    celdaC(478, 274, 237, 20, d.desviacion_pct !== null && d.desviacion_pct !== undefined ? `${numero(d.desviacion_pct, 2)} %` : '');

    // Índice de correlación: se resalta la fila del grado obtenido.
    const xI = 223;
    const xG = 382;
    const xF = 569;
    let y = 314;
    rect(doc, xI, y, xG - xI, 28, 0.6);
    rect(doc, xG, y, xF - xG, 28, 0.6);
    esc('Índice= ', xI + 3, y + 2, { size: 9.5 });
    esc('Caudal menor obtenido', xI + 3 + doc.widthOfString('Índice= '), y + 2, { size: 9.5, subrayado: true });
    esc('Caudal mayor obtenido', xI, y + 15, { size: 9.5, width: xG - xI - 6, align: 'right' });
    esc('Grado Correlación', xG, y + 15, { size: 9.5, width: xF - xG, align: 'center' });
    y += 28;
    for (const [rango, grado] of [['1', 'Perfecto'], ['0.90 a 0.99', 'Excelente'], ['0.80 a 0.89', 'Buena'], ['0.50 a 0.79', 'Regular'], ['< a 0.50', 'Mala']]) {
        const marcado = d.grado === grado;
        if (marcado) doc.save().rect(xI, y, xF - xI, 13.8).fill('#e5e7eb').restore();
        const estilo = marcado ? 'bold' : 'normal';
        celdaC(xI, y, xG - xI, 13.8, marcado && d.indice !== null && d.indice !== undefined ? `${rango}   (índice ${numero(d.indice, 3)})` : rango, { align: 'left', estilo });
        celdaC(xG, y, xF - xG, 13.8, marcado ? `${grado}${d.cumple === true ? ' · Cumple' : d.cumple === false ? ' · No cumple' : ''}` : grado, { align: 'left', estilo });
        y += 13.8;
    }
    celdaC(xI, y, xF - xI, 13.8, 'Se acepta un índice > a 0.90 (10% de desviación)');
    y += 13.8;

    // V°B° y, si hay, la observación.
    dibujarFirma(doc, imagenFirma(d.firma_vobo), 92, 398, 130, 32);
    esc('V°B°', 71, 433);
    linea(71 + doc.widthOfString('V°B°'), 216, 443);
    if (texto(d.nombre_vobo)) esc(texto(d.nombre_vobo), 92, 446, { size: 8.5 });
    if (texto(d.observacion)) esc(`Observación: ${texto(d.observacion)}`, 260, 446, { size: 8.5, width: 455 });

    pie(doc, 'caudal');
    doc.end();
    return listo;
};

// Piezas comunes para los demás formularios de Gestión de Calidad (calidad.pdf.js): mismo encabezado, cajas y pie.
export { nuevoDoc, rect, textoEnCaja, encabezado, pie, dibujarFirma, imagenFirma, texto, NEGRO };
