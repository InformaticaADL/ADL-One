import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'zlib';
import XLSX from 'xlsx';
import { codigosEnTexto, codigoNormalizado, evaluarCodigos, extensionDe, leerCodigos, encabezadoEnTexto } from './codigoDocumento.js';
import { crearZip, leerZip } from '../utils/zip.js';

test('lee códigos de formato tolerando lo que cambia el OCR', () => {
    assert.deepEqual(codigosEnTexto('CÓDIGO: OI-FoGe-22   Versión 01'), ['OI-FoGe-22']);
    assert.deepEqual(codigosEnTexto('0I – FoGe 3O / OI-FoMa-O3'), ['OI-FoGe-30', 'OI-FoMa-03']);
    assert.deepEqual(codigosEnTexto('CÓDIGO: OI-FoGe/Rhu-16(Recepción) cita Rnu-O8'), ['OI-FoGe-Rhu-16', 'OI-FoGe-Rhu-08'], 'fichas de Contrataciones');
    assert.equal(codigoNormalizado('OI-FoGe-02'), 'OI-FoGe-02');
    assert.equal(codigoNormalizado('OI-FoGe-Rhu-43'), 'OI-FoGe-Rhu-43');
});

test('lee la versión y las fechas impresas en el encabezado', () => {
    assert.deepEqual(encabezadoEnTexto('Versión 04 Fecha Vigencia 28/08/2016 Fecha Revisión 12/01/2026'),
        { version: 'Versión 04', fecha_vigencia: '2016-08-28', fecha_revision: '2026-01-12' });
    assert.equal(encabezadoEnTexto('Version 0 Fecha Vigencia 17.06.2024').fecha_vigencia, '2024-06-17');
    assert.deepEqual(encabezadoEnTexto('sin encabezado'), { version: null, fecha_vigencia: null, fecha_revision: null });
});

test('el documento vale si sus encabezados traen el código y ninguno trae otro', () => {
    assert.equal(evaluarCodigos('OI-FoGe-22', ['OI-FoGe-22', null, 'OI-FoGe-22']).valido, true);
    assert.equal(evaluarCodigos('OI-FoGe-22', [null, null]).valido, false);
    const otro = evaluarCodigos('OI-FoGe-22', ['OI-FoGe-22', 'OI-FoGe-24']);
    assert.equal(otro.valido, false);
    assert.deepEqual(otro.otros, ['OI-FoGe-24']);
});

test('extensión admitida por tipo o por nombre', () => {
    assert.equal(extensionDe('application/pdf', 'x'), 'pdf');
    assert.equal(extensionDe('application/octet-stream', 'Formato.DOCX'), 'docx');
    assert.equal(extensionDe('application/msword', 'viejo.doc'), null);
});

test('leerZip lee entradas guardadas y comprimidas', () => {
    const zip = crearZip([{ nombre: 'a.txt', datos: Buffer.from('hola') }]);
    assert.equal(leerZip(zip)[0].datos.toString(), 'hola');
});

// Un .docx mínimo: ZIP con document.xml y header1.xml comprimidos con deflate (como los guarda Word).
const docx = (encabezado, cuerpo) => {
    const entradas = [
        ['word/document.xml', `<w:document><w:body><w:p><w:r><w:t>${cuerpo}</w:t></w:r></w:p></w:body></w:document>`],
        ['word/header1.xml', `<w:hdr><w:p><w:r><w:t>${encabezado}</w:t></w:r></w:p></w:hdr>`],
    ];
    const locales = []; const centrales = []; let off = 0;
    for (const [nombre, xml] of entradas) {
        const n = Buffer.from(nombre); const crudo = Buffer.from(xml); const comp = zlib.deflateRawSync(crudo);
        const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(8, 8); l.writeUInt32LE(zlib.crc32(crudo), 14);
        l.writeUInt32LE(comp.length, 18); l.writeUInt32LE(crudo.length, 22); l.writeUInt16LE(n.length, 26);
        const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(zlib.crc32(crudo), 16);
        c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(crudo.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(off, 42);
        locales.push(l, n, comp); centrales.push(c, n); off += 30 + n.length + comp.length;
    }
    const dir = Buffer.concat(centrales);
    const fin = Buffer.alloc(22); fin.writeUInt32LE(0x06054b50, 0); fin.writeUInt16LE(entradas.length, 8); fin.writeUInt16LE(entradas.length, 10);
    fin.writeUInt32LE(dir.length, 12); fin.writeUInt32LE(off, 16);
    return Buffer.concat([...locales, dir, fin]);
};

test('Word: manda el código del encabezado, no los que cita el cuerpo', async () => {
    const r = await leerCodigos(docx('Código: OI-FoGe-22 Versión 02', 'Ver también OI-FoGe-24'), 'docx');
    assert.equal(evaluarCodigos('OI-FoGe-22', r.porHoja).valido, true);
    const otro = await leerCodigos(docx('Código: OI-FoGe-24', 'texto'), 'docx');
    assert.equal(evaluarCodigos('OI-FoGe-22', otro.porHoja).valido, false);
});

test('Excel: el código de las primeras filas de cada hoja', async () => {
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet([['Programa'], ['Código: OI-FoGe-23']]), 'H1');
    const r = await leerCodigos(XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' }), 'xlsx');
    assert.deepEqual(r.porHoja, ['OI-FoGe-23']);
});
