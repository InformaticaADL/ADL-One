import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { crearZip } from './zip.js';

/** Lee un ZIP «stored» desde su directorio central (lo mismo que hace un descompresor). */
const leer = (zip) => {
    const fin = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    const total = zip.readUInt16LE(fin + 10);
    let p = zip.readUInt32LE(fin + 16);
    const archivos = {};
    for (let i = 0; i < total; i++) {
        assert.equal(zip.readUInt32LE(p), 0x02014b50);
        const tam = zip.readUInt32LE(p + 20), largoNombre = zip.readUInt16LE(p + 28), local = zip.readUInt32LE(p + 42);
        const nombre = zip.subarray(p + 46, p + 46 + largoNombre).toString('utf8');
        const inicio = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
        archivos[nombre] = zip.subarray(inicio, inicio + tam).toString('utf8');
        p += 46 + largoNombre;
    }
    return archivos;
};

test('arma un ZIP con carpetas y nombres con tildes, y se lee igual', () => {
    const zip = crearZip([
        { nombre: '01-entrevista/Rhu-43.pdf', datos: Buffer.from('%PDF entrevista') },
        { nombre: '06-capacitacion/ronda-1/Rhu-05 Capacitación.pdf', datos: Buffer.from('%PDF capacitación') },
    ]);
    assert.deepEqual(leer(zip), {
        '01-entrevista/Rhu-43.pdf': '%PDF entrevista',
        '06-capacitacion/ronda-1/Rhu-05 Capacitación.pdf': '%PDF capacitación',
    });
});

test('ZIP vacío es válido', () => {
    assert.deepEqual(leer(crearZip([])), {});
});

test('rechaza nombres que salen de la carpeta', () => {
    assert.throws(() => crearZip([{ nombre: '../fuera.pdf', datos: Buffer.from('x') }]));
    assert.throws(() => crearZip([{ nombre: '/raiz.pdf', datos: Buffer.from('x') }]));
});

test('lo abre el descompresor del sistema (tar)', (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zip-test-'));
    try {
        const archivo = path.join(dir, 'prueba.zip');
        fs.writeFileSync(archivo, crearZip([{ nombre: 'a/b.txt', datos: Buffer.from('hola') }]));
        try {
            execFileSync('tar', ['-xf', archivo, '-C', dir], { stdio: 'ignore' });
        } catch {
            t.skip('no hay tar con soporte ZIP en este equipo');
            return;
        }
        assert.equal(fs.readFileSync(path.join(dir, 'a', 'b.txt'), 'utf8'), 'hola');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
