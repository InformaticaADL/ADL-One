// Prueba el esquema de un formulario OI-FoGe-Rhu: lo llena con datos de muestra y guarda cada página como PNG para
// revisar a ojo que cada valor quede en su lugar.
//
// Uso (desde api-backend-adlone):  node scripts/formatosRhu/probar.mjs Rhu-03 [--opcion=ultima]
//   --opcion=ultima  elige la última opción de cada campo de opciones (para revisar esas casillas también).
// Salida: scripts/formatosRhu/salida/Rhu-03-p0.png, -p1.png… (y el PDF).

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import { pdfFormulario } from '../../src/services/contrataciones.pdf.js';
import { ESQUEMAS, camposDe } from '../../src/services/formatosRhu/index.js';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const SALIDA = path.join(DIR, 'salida');
const codigo = process.argv[2];
const ultima = process.argv.includes('--opcion=ultima');
const esquema = ESQUEMAS[codigo];
if (!esquema) {
    console.error(`No hay esquema para ${codigo} (o el JSON tiene un error). Esquemas: ${Object.keys(ESQUEMAS).join(', ') || 'ninguno'}`);
    process.exit(1);
}

// Una firma de muestra: un trazo dibujado en un lienzo.
const { createCanvas } = await import('@napi-rs/canvas');
const lienzo = createCanvas(400, 150);
const ctx = lienzo.getContext('2d');
ctx.strokeStyle = '#000';
ctx.lineWidth = 4;
ctx.beginPath();
ctx.moveTo(40, 100);
ctx.bezierCurveTo(90, 20, 140, 140, 200, 70);
ctx.bezierCurveTo(250, 20, 300, 130, 360, 60);
ctx.stroke();
const FIRMA = `data:image/png;base64,${(await lienzo.encode('png')).toString('base64')}`;

const datos = {};
for (const c of camposDe(esquema)) {
    const ops = c.opciones ?? [];
    switch (c.tipo) {
        case 'texto': datos[c.clave] = `${c.etiqueta ?? c.clave} prueba`.slice(0, c.max ?? 60); break;
        case 'numero': datos[c.clave] = '85'; break;
        case 'fecha': datos[c.clave] = '2026-12-10'; break;
        case 'area': datos[c.clave] = 'Texto de prueba en varias líneas para revisar que el área tenga el alto y el ancho correctos dentro del formulario original, sin salirse del recuadro.'; break;
        case 'opcion': datos[c.clave] = ops.length ? ops[ultima ? ops.length - 1 : 0].valor : ''; break;
        case 'marca': datos[c.clave] = true; break;
        case 'firma': datos[c.clave] = FIRMA; break;
        case 'tabla':
            // Cada fila elige una columna distinta (rotando), así se ven todas las columnas.
            datos[c.clave] = Object.fromEntries((c.filas ?? []).map((f, i) => [f.clave, ops.length ? ops[i % ops.length].valor : '']));
            if (c.obs) datos[`${c.clave}_obs`] = Object.fromEntries((c.filas ?? []).map((f) => [f.clave, 'obs prueba']));
            break;
        case 'lista':
            datos[c.clave] = (c.filas ?? []).map((_, i) => Object.fromEntries((c.columnas ?? []).map((col) => [
                col.clave, col.tipo === 'fecha' ? '2026-12-10' : `${col.etiqueta ?? col.clave} ${i + 1}`,
            ])));
            break;
        default: break;
    }
}

const pdf = await pdfFormulario(codigo, datos);
fs.mkdirSync(SALIDA, { recursive: true });
fs.writeFileSync(path.join(SALIDA, `${codigo}.pdf`), pdf);

// Cada página a PNG (para mirarla).
const require = createRequire(import.meta.url);
const raiz = path.dirname(require.resolve('pdfjs-dist/package.json'));
const dir = (d) => `${path.join(raiz, d).split(path.sep).join('/')}/`;
const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
const tarea = getDocument({ data: new Uint8Array(pdf), standardFontDataUrl: dir('standard_fonts'), cMapUrl: dir('cmaps'), cMapPacked: true, wasmUrl: dir('wasm'), isEvalSupported: false });
const doc = await tarea.promise;
const archivos = [];
for (let n = 1; n <= doc.numPages; n++) {
    const pagina = await doc.getPage(n);
    const vista = pagina.getViewport({ scale: 1.6 });
    const cv = createCanvas(Math.round(vista.width), Math.round(vista.height));
    const c2 = cv.getContext('2d');
    c2.fillStyle = '#fff';
    c2.fillRect(0, 0, cv.width, cv.height);
    await pagina.render({ canvasContext: c2, viewport: vista, canvas: cv }).promise;
    const salida = path.join(SALIDA, `${codigo}-p${n - 1}.png`);
    fs.writeFileSync(salida, await cv.encode('png'));
    archivos.push(salida);
}
await tarea.destroy();
console.log(`OK ${codigo}: ${camposDe(esquema).length} campos, ${archivos.length} página(s)`);
archivos.forEach((a) => console.log(a));
