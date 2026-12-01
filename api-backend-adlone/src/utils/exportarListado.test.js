import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { excelDeListado, pdfDeListado, leerFilas } from './exportarListado.js';

const columnas = [{ clave: 'ficha', titulo: 'Ficha', ancho: 10 }, { clave: 'centro', titulo: 'Centro', ancho: 30 }];

test('el Excel lleva los títulos, las filas y no interpreta fórmulas', async () => {
    const buffer = await excelDeListado({ titulo: 'Fichas', columnas, filas: [{ ficha: 12, centro: '=1+1' }, { ficha: 13 }] });
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(buffer);
    const hoja = libro.worksheets[0];
    assert.deepEqual([hoja.getCell('A1').value, hoja.getCell('B1').value], ['Ficha', 'Centro']);
    assert.deepEqual([hoja.getCell('A2').value, hoja.getCell('B2').value], [12, '=1+1']);
    assert.equal(typeof hoja.getCell('B2').value, 'string');
    assert.equal(hoja.rowCount, 3);
});

test('el PDF se genera, también con muchas filas', async () => {
    const filas = Array.from({ length: 120 }, (_, i) => ({ ficha: i, centro: 'Centro de cultivo con un nombre bastante largo que ocupa varias líneas' }));
    const pdf = await pdfDeListado({ titulo: 'Fichas', columnas, filas });
    assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
    assert.ok(pdf.length > 2000);
});

test('de lo que llega solo se toman las columnas conocidas, como texto corto', () => {
    const filas = leerFilas([{ ficha: 5, centro: 'x'.repeat(900), clave: 'ajena' }, null], columnas);
    assert.equal(filas.length, 1);
    assert.deepEqual(Object.keys(filas[0]), ['ficha', 'centro']);
    assert.equal(filas[0].centro.length, 300);
});
