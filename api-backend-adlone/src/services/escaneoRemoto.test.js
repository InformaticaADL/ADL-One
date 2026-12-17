import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createCanvas } from '@napi-rs/canvas';
import escaneoRemotoService, { pdfDeImagenes } from './escaneoRemoto.service.js';
import { cerrarLector } from './codigoFormulario.js';

after(cerrarLector);

const hoja = async (texto, w = 850, h = 1100) => {
    const cv = createCanvas(w, h);
    const c = cv.getContext('2d');
    c.fillStyle = '#fff'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#000'; c.font = '40px sans-serif'; c.fillText(texto, 60, 120);
    return cv.encode('jpeg');
};
const paginasDe = (pdf) => (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;

test('arma un PDF con una página por hoja, en orden', async () => {
    const pdf = await pdfDeImagenes([await hoja('Hoja 1'), await hoja('Hoja 2', 1100, 850), await hoja('Hoja 3')]);
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
    assert.equal(paginasDe(pdf), 3);
});

test('con tamaño fijo todas las páginas son carta, aunque las fotos tengan otro tamaño', async () => {
    const pdf = await pdfDeImagenes([await hoja('Hoja 1'), await hoja('Hoja 2', 700, 1300), await hoja('Hoja 3', 1500, 1900)], { tamanoFijo: true });
    const cajas = pdf.toString('latin1').match(/\/MediaBox\s*\[[^\]]*\]/g) || [];
    assert.equal(cajas.length, 3);
    for (const c of cajas) assert.match(c, /0 0 612 792/);
});

test('una hoja que no es imagen se rechaza', async () => {
    await assert.rejects(pdfDeImagenes([Buffer.from('no soy una imagen')]), /no es una imagen válida/);
});

test('ciclo completo: QR, envío de hojas, estado LISTO y un solo uso', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'escaneo-'));
    let guardado = null;
    const s = await escaneoRemotoService.crear({
        titulo: 'OI-FoGe-Rhu-03 · Inducción', subtitulo: 'Proceso N° 000001 · paso 3', usuario: { id: 7 },
        url: (t) => `http://servidor:8002/escaneo/${t}`,
        guardar: async (archivo, quien) => { guardado = { ...archivo, pdf: fs.readFileSync(archivo.path), quien }; return [{ id_documento: 1, codigo: 'Rhu-03' }]; },
    });
    assert.match(s.token, /^[a-f0-9]{64}$/);
    assert.ok(s.qr.startsWith('data:image/png;base64,'));
    assert.equal(s.url, `http://servidor:8002/escaneo/${s.token}`);

    assert.deepEqual(escaneoRemotoService.info(s.token), { titulo: 'OI-FoGe-Rhu-03 · Inducción', subtitulo: 'Proceso N° 000001 · paso 3', estado: 'PENDIENTE' });
    assert.equal(escaneoRemotoService.estado(s.token, 7).estado, 'PENDIENTE');
    assert.throws(() => escaneoRemotoService.estado(s.token, 99), /otro usuario/);

    const r = await escaneoRemotoService.recibir(s.token, [{ buffer: await hoja('A') }, { buffer: await hoja('B') }], tmp);
    assert.equal(r.paginas, 2);
    assert.equal(guardado.mimetype, 'application/pdf');
    assert.equal(guardado.quien.id, 7);
    assert.equal(paginasDe(guardado.pdf), 2);

    const e = escaneoRemotoService.estado(s.token, 7);
    assert.equal(e.estado, 'LISTO');
    assert.equal(e.paginas, 2);
    assert.deepEqual(e.documentos, [{ id_documento: 1, codigo: 'Rhu-03' }]);

    // El mismo QR no sirve para enviar otro documento.
    await assert.rejects(escaneoRemotoService.recibir(s.token, [{ buffer: await hoja('C') }], tmp), /ya se envió/);
    fs.rmSync(tmp, { recursive: true, force: true });
});

test('un token desconocido no existe', () => {
    assert.throws(() => escaneoRemotoService.info('a'.repeat(64)), /no existe o ya se usó/);
    assert.equal(escaneoRemotoService.estado('b'.repeat(64)).estado, 'VENCIDO');
});

// ── Código del formulario en las hojas (OCR local) ──────────────────────────────────────────────────────────────────

const conEncabezado = async (codigo, cuerpo = '') => {
    const cv = createCanvas(1240, 1600);
    const c = cv.getContext('2d');
    c.fillStyle = '#fff'; c.fillRect(0, 0, 1240, 1600);
    c.fillStyle = '#000'; c.font = '30px sans-serif';
    c.fillText('FORMULARIO DE RECURSOS HUMANOS', 300, 120);
    c.fillText(`CÓDIGO: OI-FoGe/${codigo}(Recepción de Reglamento Interno)`, 60, 260);
    if (cuerpo) c.fillText(cuerpo, 60, 420);
    return cv.encode('jpeg');
};

const sesionCon = (codigo, guardar = async () => [{ id_documento: 1 }]) => escaneoRemotoService.crear({
    titulo: 'Escaneo', subtitulo: 'Proceso', usuario: { id: 7 }, url: (t) => `http://servidor/escaneo/${t}`, codigo, guardar,
});

test('acepta el documento cuando el encabezado trae el código del formulario pedido', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'escaneo-'));
    const s = await sesionCon('Rhu-16');
    const r = await escaneoRemotoService.recibir(s.token, [{ buffer: await conEncabezado('Rhu-16') }], tmp);
    assert.equal(r.paginas, 1);
    assert.equal(escaneoRemotoService.estado(s.token, 7).estado, 'LISTO');
    fs.rmSync(tmp, { recursive: true, force: true });
});

test('rechaza el documento de otro formulario con «Documento inválido» y deja reintentar', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'escaneo-'));
    let guardados = 0;
    const s = await sesionCon('Rhu-16', async () => { guardados++; return [{ id_documento: 1 }]; });
    await assert.rejects(
        escaneoRemotoService.recibir(s.token, [{ buffer: await conEncabezado('Rhu-03') }], tmp),
        (e) => e.statusCode === 422 && /^Documento inválido, intente con otro documento/.test(e.message) && /Rhu-03/.test(e.message),
    );
    assert.equal(guardados, 0, 'no se guarda nada');
    const e = escaneoRemotoService.estado(s.token, 7);
    assert.equal(e.estado, 'PENDIENTE');
    assert.match(e.mensaje, /Documento inválido/);
    // La misma sesión sirve para enviar el documento correcto.
    await escaneoRemotoService.recibir(s.token, [{ buffer: await conEncabezado('Rhu-16') }], tmp);
    assert.equal(guardados, 1);
    fs.rmSync(tmp, { recursive: true, force: true });
});

test('rechaza una hoja sin código de formulario', async () => {
    const s = await sesionCon('Rhu-16');
    await assert.rejects(escaneoRemotoService.recibir(s.token, [{ buffer: await hoja('Una hoja cualquiera') }], os.tmpdir()), /Documento inválido/);
});
