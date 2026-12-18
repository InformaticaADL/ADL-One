import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'os';
import { createCanvas } from '@napi-rs/canvas';
import { PDFDocument } from 'pdf-lib';
import { comoPdf } from './expedienteEquipo.service.js';

const foto = (w, h, tipo) => {
    const c = createCanvas(w, h);
    const x = c.getContext('2d');
    x.fillStyle = '#336699'; x.fillRect(0, 0, w, h);
    return c.toBuffer(tipo);
};

test('un PDF se incluye con todas sus hojas', async () => {
    const d = await PDFDocument.create();
    d.addPage(); d.addPage(); d.addPage();
    const pdf = await comoPdf(Buffer.from(await d.save()), '.pdf', os.tmpdir());
    assert.equal(pdf.getPageCount(), 3);
});

test('un PDF se reconoce por su contenido aunque la extensión diga otra cosa', async () => {
    const d = await PDFDocument.create();
    d.addPage();
    const pdf = await comoPdf(Buffer.from(await d.save()), '.bin', os.tmpdir());
    assert.equal(pdf.getPageCount(), 1);
});

test('una foto va en una hoja, horizontal si la foto es apaisada', async () => {
    const vertical = await comoPdf(foto(600, 900, 'image/jpeg'), '.jpg', os.tmpdir());
    assert.equal(vertical.getPageCount(), 1);
    assert.deepEqual(Object.values(vertical.getPage(0).getSize()), [612, 792]);
    const apaisada = await comoPdf(foto(900, 600, 'image/png'), '.png', os.tmpdir());
    assert.deepEqual(Object.values(apaisada.getPage(0).getSize()), [792, 612]);
    const webp = await comoPdf(foto(400, 300, 'image/webp'), '.webp', os.tmpdir());
    assert.equal(webp.getPageCount(), 1);
});

test('un formato que no se puede leer se informa', async () => {
    await assert.rejects(comoPdf(Buffer.from('hola'), '.xyz', os.tmpdir()), /no se puede incluir/);
});
