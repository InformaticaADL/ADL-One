import PDFDocument from 'pdfkit';
import { rect, textoEnCaja, encabezado, NEGRO } from './fichasEquipo.pdf.js';

// OI-FoGe-23 · Programa Mantención y Calibración Externa de Equipos, con el formato del Word:
// carta horizontal, márgenes de 1 cm a los lados, encabezado del formulario centrado (443 pt, como en el Word) con
// «Fecha de Actualización» debajo, una tabla por grupo de equipos (pHp, MAU, MCA…) con su cabecera, filas en verde
// claro, X en los meses que corresponde, «C: Contrastación / V: Verificación» al final y «Página X de Y» al pie.

const VERDE = '#C5E0B3';
const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const MARGEN = 28.35; // 567 twips
const ANCHO_ENC = 443.35; // tabla del encabezado del Word
const INICIO = 42.5; // el encabezado del Word va a 850 twips del borde
const MARGEN_INF = 64; // 1276 twips

const fechaPuntos = (ymd) => (ymd ? `${ymd.slice(8, 10)}.${ymd.slice(5, 7)}.${ymd.slice(2, 4)}` : '');

export const pdfProgramaMantencion = ({ anio, filas = [], actualizacion, encabezado: enc } = {}) => {
    const doc = new PDFDocument({
        size: 'LETTER', layout: 'landscape', bufferPages: true,
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
        info: { Title: `OI-FoGe-23 Programa Mantención ${anio || ''}`.trim(), Author: 'ADL One' },
    });
    const chunks = [];
    const listo = new Promise((resolve, reject) => {
        doc.on('data', (c) => chunks.push(c));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);
    });

    const W = doc.page.width - MARGEN * 2;
    const fijas = [
        { clave: 'codigo', titulo: 'Código equipo', w: 82 },
        { clave: 'equipo', titulo: 'Equipo', w: 101 },
        { clave: 'actividad', titulo: 'Actividad', sub: '(Calibración/Mantención)', w: 112 },
        { clave: 'frecuencia', titulo: 'Frecuencia', w: 52 },
        { clave: 'cv', titulo: 'C/V', w: 44 },
        { clave: 'frecuencia_cv', titulo: 'Frecuencia', w: 66 },
    ];
    const anchoFijas = fijas.reduce((s, c) => s + c.w, 0);
    const wMes = (W - anchoFijas) / 12;
    const limite = () => doc.page.height - MARGEN_INF;

    const cabeceraPagina = () => {
        const xEnc = (doc.page.width - ANCHO_ENC) / 2;
        const y = encabezado(doc, 'programa_mantencion', xEnc, INICIO, ANCHO_ENC, enc);
        doc.font('Helvetica').fontSize(9).fillColor(NEGRO)
            .text(`Fecha de Actualización: ${fechaPuntos(actualizacion)}`, MARGEN, y + 6, { lineBreak: false });
        return y + 24;
    };

    const H1 = 15;
    const H2 = 14;
    const cabeceraTabla = (y) => {
        let x = MARGEN;
        for (const c of fijas) {
            if (c.sub) {
                rect(doc, x, y, c.w, H1);
                textoEnCaja(doc, x, y, c.w, H1, c.titulo, { size: 7, bold: true, pad: 2 });
                rect(doc, x, y + H1, c.w, H2);
                textoEnCaja(doc, x, y + H1, c.w, H2, c.sub, { size: 7, bold: true, pad: 2 });
            } else {
                rect(doc, x, y, c.w, H1 + H2);
                textoEnCaja(doc, x, y, c.w, H1 + H2, c.titulo, { size: 7, bold: true, pad: 2 });
            }
            x += c.w;
        }
        rect(doc, x, y, wMes * 12, H1);
        textoEnCaja(doc, x, y, wMes * 12, H1, String(anio || ''), { size: 7, bold: true, pad: 2 });
        MESES.forEach((m, i) => {
            rect(doc, x + i * wMes, y + H1, wMes, H2);
            textoEnCaja(doc, x + i * wMes, y + H1, wMes, H2, m, { size: 7, bold: true, pad: 1 });
        });
        return y + H1 + H2;
    };

    const altoFila = (f) => {
        doc.font('Helvetica').fontSize(6);
        let h = 12;
        for (const c of fijas) h = Math.max(h, doc.heightOfString(String(f[c.clave] ?? ''), { width: c.w - 4, lineGap: 0.5 }) + 5);
        return h;
    };

    const dibujarFila = (f, y, h) => {
        doc.save().rect(MARGEN, y, W, h).fill(VERDE).restore();
        let x = MARGEN;
        for (const c of fijas) {
            rect(doc, x, y, c.w, h, 0.5);
            textoEnCaja(doc, x, y, c.w, h, String(f[c.clave] ?? ''), { size: 6, pad: 2 });
            x += c.w;
        }
        for (let i = 0; i < 12; i++) {
            rect(doc, x + i * wMes, y, wMes, h, 0.5);
            if (f.meses?.[i]) textoEnCaja(doc, x + i * wMes, y, wMes, h, 'X', { size: 6, pad: 1 });
        }
    };

    let y = cabeceraPagina();
    const grupos = [];
    for (const f of filas) {
        const ultimo = grupos[grupos.length - 1];
        if (ultimo && ultimo.clave === f.grupo) ultimo.filas.push(f);
        else grupos.push({ clave: f.grupo, filas: [f] });
    }

    if (!grupos.length) {
        y = cabeceraTabla(y);
        rect(doc, MARGEN, y, W, 16);
        textoEnCaja(doc, MARGEN, y, W, 16, 'Sin equipos para este año.', { size: 7 });
        y += 16;
    }

    grupos.forEach((g, gi) => {
        if (gi > 0) y += 10;
        // La cabecera del grupo no queda sola al final de la hoja.
        if (y + H1 + H2 + altoFila(g.filas[0]) > limite()) { doc.addPage(); y = cabeceraPagina(); }
        y = cabeceraTabla(y);
        for (const f of g.filas) {
            const h = altoFila(f);
            if (y + h > limite()) {
                doc.addPage();
                y = cabeceraTabla(cabeceraPagina());
            }
            dibujarFila(f, y, h);
            y += h;
        }
    });

    if (y + 26 > limite()) { doc.addPage(); y = cabeceraPagina(); }
    doc.font('Helvetica').fontSize(7).fillColor(NEGRO)
        .text('C: Contrastación', MARGEN, y + 6, { lineBreak: false })
        .text('V: Verificación', MARGEN, y + 15, { lineBreak: false });

    const rango = doc.bufferedPageRange();
    for (let i = 0; i < rango.count; i++) {
        doc.switchToPage(rango.start + i);
        doc.font('Helvetica').fontSize(8).fillColor(NEGRO)
            .text(`Página ${i + 1} de ${rango.count}`, MARGEN, doc.page.height - 34, { width: W, align: 'right', lineBreak: false });
    }
    doc.end();
    return listo;
};
