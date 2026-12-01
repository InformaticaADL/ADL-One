import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';

// Listados en Excel o PDF (apaisado) para el botón «Exportar». columnas: [{ clave, titulo, ancho }] (ancho relativo).

const texto = (v) => (v === null || v === undefined ? '' : String(v));

/** De filas que llegan del navegador: solo las columnas conocidas y textos acotados. */
export const leerFilas = (filas, columnas) => (Array.isArray(filas) ? filas : [])
    .filter((f) => f && typeof f === 'object')
    .map((f) => Object.fromEntries(columnas.map((c) => [c.clave, texto(f[c.clave]).slice(0, 300)])));

export const excelDeListado = async ({ titulo, columnas, filas }) => {
    const libro = new ExcelJS.Workbook();
    const hoja = libro.addWorksheet(String(titulo || 'Listado').replace(/[\\/?*[\]:]/g, ' ').slice(0, 31), { views: [{ state: 'frozen', ySplit: 1 }] });
    hoja.columns = columnas.map((c) => ({ header: c.titulo, key: c.clave, width: c.ancho || 18 }));
    // Los valores van como datos (una celda de texto nunca se interpreta como fórmula).
    filas.forEach((f) => hoja.addRow(columnas.map((c) => f[c.clave] ?? '')));
    hoja.getRow(1).font = { bold: true };
    hoja.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columnas.length } };
    return Buffer.from(await libro.xlsx.writeBuffer());
};

export const pdfDeListado = ({ titulo, columnas, filas }) => new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 28, bufferPages: true });
    const partes = [];
    doc.on('data', (d) => partes.push(d));
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);
    try {
        const X = 28;
        const ancho = doc.page.width - 56;
        const total = columnas.reduce((s, c) => s + (c.ancho || 18), 0);
        const anchos = columnas.map((c) => ((c.ancho || 18) / total) * ancho);
        const fila = (valores, y, { negrita = false, fondo = null } = {}) => {
            doc.font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(7.5);
            const alto = Math.max(14, ...valores.map((v, i) => doc.heightOfString(v || ' ', { width: anchos[i] - 6 }) + 6));
            if (fondo) doc.save().rect(X, y, ancho, alto).fill(fondo).restore();
            let x = X;
            valores.forEach((v, i) => {
                doc.fillColor('#000').text(v, x + 3, y + 3, { width: anchos[i] - 6 });
                x += anchos[i];
            });
            doc.save().lineWidth(0.3).strokeColor('#bbbbbb').moveTo(X, y + alto).lineTo(X + ancho, y + alto).stroke().restore();
            return alto;
        };
        const encabezado = () => {
            doc.font('Helvetica-Bold').fontSize(12).fillColor('#000').text(titulo, X, 28, { width: ancho });
            let y = doc.y + 8;
            y += fila(columnas.map((c) => c.titulo), y, { negrita: true, fondo: '#e8eef7' });
            return y;
        };
        let y = encabezado();
        const limite = doc.page.height - 44;
        for (const f of filas) {
            const valores = columnas.map((c) => texto(f[c.clave]));
            doc.font('Helvetica').fontSize(7.5);
            const alto = Math.max(14, ...valores.map((v, i) => doc.heightOfString(v || ' ', { width: anchos[i] - 6 }) + 6));
            if (y + alto > limite) { doc.addPage(); y = encabezado(); }
            y += fila(valores, y);
        }
        const paginas = doc.bufferedPageRange();
        for (let i = 0; i < paginas.count; i += 1) {
            doc.switchToPage(i);
            doc.page.margins.bottom = 0;
            doc.font('Helvetica').fontSize(7).fillColor('#555').text(`${filas.length} registros. Página ${i + 1} de ${paginas.count}`, X, doc.page.height - 24, { width: ancho, align: 'right', lineBreak: false });
        }
        doc.end();
    } catch (e) {
        reject(e);
    }
});
