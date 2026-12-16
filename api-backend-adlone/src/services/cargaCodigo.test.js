import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { agrupar, pasoPorCodigo } from './cargaCodigo.service.js';
import { afin, ubicar, zonasDe, firmasDeHojas } from './firmasPapel.js';
import { leerHoja, cerrarLector } from './codigoFormulario.js';
import { paginasDe } from './contrataciones.pdf.js';
import { areaPorId } from '../utils/rutaIngreso.js';

after(cerrarLector);

const ruta = pasoPorCodigo(areaPorId('gc-contrat-muestreador'));

// ── Agrupar hojas por código ────────────────────────────────────────────────────────────────────────────────────────

test('la ruta del muestreador incluye sus formularios con su paso', () => {
    assert.equal(ruta.get('Rhu-43'), 1);
    assert.ok(ruta.has('Rhu-16'));
    assert.ok(ruta.has('Rhu-11')); // plan del muestreador
    assert.ok(!ruta.has('Rhu-44')); // plan de Jefe de Terreno
});

test('cada hoja va al formulario de su código y un formulario separado en la pila se junta', () => {
    const { grupos, sinAsignar } = agrupar([{ codigo: 16 }, { codigo: 13 }, { codigo: 16 }], ruta);
    assert.deepEqual(grupos, [
        { codigo: 'Rhu-16', hojas: [0, 2] },
        { codigo: 'Rhu-13', hojas: [1] },
    ]);
    assert.deepEqual(sinAsignar, []);
});

test('una hoja sin código no se pega a la anterior: queda sin asignar para elegir su formulario', () => {
    const { grupos, sinAsignar } = agrupar([{ codigo: 16 }, { codigo: null }, { codigo: 13 }, { codigo: null }], ruta);
    assert.deepEqual(grupos, [
        { codigo: 'Rhu-16', hojas: [0] },
        { codigo: 'Rhu-13', hojas: [2] },
    ]);
    assert.deepEqual(sinAsignar.map((x) => x.i), [1, 3]);
});

test('hojas sin código al inicio o de otro cargo quedan sin asignar con su motivo', () => {
    const { grupos, sinAsignar } = agrupar([{ codigo: null }, { codigo: 44 }, { codigo: null }, { codigo: 13 }], ruta);
    assert.deepEqual(grupos, [{ codigo: 'Rhu-13', hojas: [3] }]);
    assert.deepEqual(sinAsignar.map((s) => [s.i, s.codigoLeido]), [[0, null], [1, 'Rhu-44'], [2, null]]);
    assert.match(sinAsignar[1].motivo, /no es de la ruta/);
});

test('hojas seguidas del mismo código forman un solo documento', () => {
    const { grupos, sinAsignar } = agrupar([{ codigo: 15 }, { codigo: 15 }, { codigo: null }], ruta);
    assert.deepEqual(grupos, [{ codigo: 'Rhu-15', hojas: [0, 1] }]);
    assert.deepEqual(sinAsignar.map((x) => x.i), [2]);
});

// ── Ubicar la foto sobre el formato ─────────────────────────────────────────────────────────────────────────────────

const girar = (g, s, dx, dy) => (x, y) => {
    const r = (g * Math.PI) / 180;
    return { x: s * (Math.cos(r) * x - Math.sin(r) * y) + dx, y: s * (Math.sin(r) * x + Math.cos(r) * y) + dy };
};

test('afin recupera una transformación exacta', () => {
    const t = girar(3, 0.4, 10, -20); // formato → foto
    const pares = [[0, 0], [100, 0], [0, 100], [50, 70], [300, 400]].map(([x, y]) => { const p = t(x, y); return { px: p.x, py: p.y, tx: x, ty: y }; });
    const m = afin(pares);
    for (const p of pares) {
        assert.ok(Math.abs(m.a * p.px + m.c * p.py + m.e - p.tx) < 1e-6);
        assert.ok(Math.abs(m.b * p.px + m.d * p.py + m.f - p.ty) < 1e-6);
    }
    assert.equal(afin([{ px: 0, py: 0, tx: 0, ty: 0 }, { px: 1, py: 1, tx: 1, ty: 1 }, { px: 2, py: 2, tx: 2, ty: 2 }]), null); // colineales
});

test('ubicar ignora palabras mal leídas y exige referencias suficientes', () => {
    const textos = ['nombre', 'trabajador', 'firma', 'recepcion', 'reglamento', 'interno', 'higiene', 'seguridad', 'empresa', 'fecha'];
    const plantilla = new Map(textos.map((k, i) => [k, { x: 40 + (i % 4) * 140, y: 60 + Math.floor(i / 4) * 230 }]));
    const t = girar(-2, 3.2, 80, 40);
    const foto = textos.map((k) => { const p = t(plantilla.get(k).x, plantilla.get(k).y); return { texto: k, x: p.x, y: p.y, conf: 90 }; });
    foto[2] = { ...foto[2], x: foto[2].x + 400 }; // una palabra fuera de lugar (OCR equivocado)
    const m = ubicar(foto, { palabras: plantilla });
    assert.ok(m && m.referencias >= 8);
    const p = foto[0];
    assert.ok(Math.hypot(m.a * p.x + m.c * p.y + m.e - 40, m.b * p.x + m.d * p.y + m.f - 60) < 1);
    assert.equal(ubicar(foto.slice(0, 3), { palabras: plantilla }), null);
});

test('las zonas de firma y huella salen del esquema', () => {
    const claves = zonasDe('Rhu-17').map((z) => `${z.clave}:${z.tipo}`);
    assert.ok(claves.includes('firma_individual:firma'));
    assert.ok(claves.includes('huella_individual:huella'));
});

// ── Humo: hoja del Rhu-13 con una huella → recorte solo donde hay tinta ─────────────────────────────────────────────

const hojaRhu13 = async (conHuella) => {
    const p = (await paginasDe('Rhu-13'))[0];
    const img = await loadImage(p.imagen);
    const cv = createCanvas(img.width, img.height);
    const c = cv.getContext('2d');
    c.drawImage(img, 0, 0);
    if (conHuella) {
        const k = img.width / p.ancho;
        const z = zonasDe('Rhu-13').find((x) => x.tipo === 'huella');
        c.strokeStyle = '#333'; c.lineWidth = 2;
        for (let r = 4; r < Math.min(z.ancho, z.alto) * k * 0.4; r += 4) {
            c.beginPath(); c.ellipse((z.x + z.ancho / 2) * k, (z.y + z.alto / 2) * k, r * 0.75, r, 0.2, 0, Math.PI * 2); c.stroke();
        }
    }
    return leerHoja(cv.toBuffer('image/png'));
};

test('firmasDeHojas pasa la huella dibujada y no inventa firmas en una hoja en blanco', { timeout: 120_000 }, async () => {
    const conHuella = await firmasDeHojas('Rhu-13', [await hojaRhu13(true)]);
    assert.equal(conHuella.ubicadas, 1);
    assert.match(conHuella.firmas.huella_trabajador ?? '', /^data:image\/png;base64,/);
    const enBlanco = await firmasDeHojas('Rhu-13', [await hojaRhu13(false)]);
    assert.equal(enBlanco.firmas.huella_trabajador, undefined);
});
