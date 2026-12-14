import fs from 'fs';
import os from 'os';
import path from 'path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { leerHoja } from './codigoFormulario.js';
import { paginasDe } from './contrataciones.pdf.js';
import { ESQUEMAS, camposDe } from './formatosRhu/index.js';

// Firmas y huellas del papel al formulario digital (carga por código de Contrataciones).
//
// 1. UBICAR la hoja: el OCR lee las palabras impresas de la foto y de la página del formato original; las que aparecen
//    una sola vez en ambas son puntos de referencia. Con ellos se calcula cómo está girada, desplazada y escalada la
//    foto (transformación afín, con RANSAC para descartar palabras mal leídas).
// 2. RECORTAR la zona de cada firma (campo «firma» del esquema: centro de la línea, la línea, ancho y alto) y de cada
//    marca del esquema (`marcas`: huellas y firmas que no son campo), llevándola a la medida del formato.
// 3. LIMPIAR: queda solo la tinta; se quitan las líneas impresas (la raya de la firma, el borde del recuadro) y el papel.
//    Una zona sin tinta suficiente queda vacía.
//
// Lo recortado se guarda solo en los datos de ESE formulario (se ve en su PDF). No es la firma registrada de nadie.

const sinTildes = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
/** Palabras que sirven de referencia: largas, con letras y bien leídas. */
const sirve = (k, conf) => k.length >= 4 && /[a-z]/.test(k) && conf >= 60;

/** Palabras que aparecen una sola vez, con su centro multiplicado por `escala` (px → pt en el formato). */
const unicas = (palabras, escala) => {
    const porTexto = new Map();
    for (const p of palabras) {
        const k = sinTildes(p.texto);
        if (!sirve(k, p.conf)) continue;
        porTexto.set(k, [...(porTexto.get(k) || []), p]);
    }
    const m = new Map();
    for (const [k, lista] of porTexto) if (lista.length === 1) m.set(k, { x: lista[0].x * escala, y: lista[0].y * escala });
    return m;
};

// Palabras de cada página del formato original, leídas una vez con el mismo OCR (así se tokenizan igual que la foto).
// Quedan en memoria y en un caché en disco (leer toda la ruta de un cargo toma unos minutos; el caché se rehace solo si
// cambia la versión del caché).
const plantillas = new Map();
const VERSION_CACHE = 1;
const CARPETA_CACHE = path.join(os.tmpdir(), 'adlone-plantillas-rhu');
const archivoCache = (codigo) => path.join(CARPETA_CACHE, `${codigo.replace(/[^A-Za-z0-9-]/g, '')}.v${VERSION_CACHE}.json`);
export const plantillaDe = async (codigo) => {
    if (plantillas.has(codigo)) return plantillas.get(codigo);
    try {
        const guardada = JSON.parse(fs.readFileSync(archivoCache(codigo), 'utf8'));
        const lista = guardada.map((p) => ({ ancho: p.ancho, alto: p.alto, palabras: new Map(p.palabras) }));
        plantillas.set(codigo, lista);
        return lista;
    } catch { /* sin caché: se lee el formato */ }
    const paginas = await paginasDe(codigo);
    if (!paginas) return null;
    const lista = [];
    for (const p of paginas) {
        const hoja = await leerHoja(p.imagen);
        lista.push({ ancho: p.ancho, alto: p.alto, palabras: unicas(hoja.palabras, p.ancho / hoja.ancho) });
    }
    plantillas.set(codigo, lista);
    try {
        fs.mkdirSync(CARPETA_CACHE, { recursive: true });
        fs.writeFileSync(archivoCache(codigo), JSON.stringify(lista.map((p) => ({ ...p, palabras: [...p.palabras] }))));
    } catch { /* sin caché en disco: queda en memoria */ }
    return lista;
};

/**
 * Formulario de una hoja SIN código legible, por su contenido: se compara con cada página de los formatos de
 * `codigos` y gana el que más palabras de referencia confirma. Solo si es claro (bastantes referencias y bien por sobre
 * el segundo); si no, null. Devuelve { codigo, pagina, referencias } | null.
 */
const MIN_REFS_CONTENIDO = 12;
export const formularioPorContenido = async (palabras, codigos) => {
    // La mejor página de cada formulario; después, el mejor formulario y el segundo.
    const porFormulario = [];
    for (const codigo of codigos) {
        const plantilla = await plantillaDe(codigo);
        if (!plantilla) continue;
        let mejor = { codigo, pagina: -1, referencias: 0 };
        plantilla.forEach((pag, pagina) => {
            const r = ubicar(palabras, pag)?.referencias ?? 0;
            if (r > mejor.referencias) mejor = { codigo, pagina, referencias: r };
        });
        porFormulario.push(mejor);
    }
    porFormulario.sort((a, b) => b.referencias - a.referencias);
    const [primero, segundo] = porFormulario;
    if (!primero || primero.referencias < MIN_REFS_CONTENIDO || primero.referencias < (segundo?.referencias ?? 0) * 1.5) return null;
    return primero;
};

const determinante = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1])
    - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
    + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
/** Sistema 3×3 por Cramer; null si no tiene solución única. */
const resolver3 = (m, v) => {
    const d = determinante(m);
    if (Math.abs(d) < 1e-9) return null;
    return [0, 1, 2].map((k) => determinante(m.map((fila, i) => fila.map((x, j) => (j === k ? v[i] : x)))) / d);
};

/**
 * Transformación afín por mínimos cuadrados que lleva la foto al formato: tx = a·px + c·py + e, ty = b·px + d·py + f.
 * @param pares [{ px, py, tx, ty }]
 */
export const afin = (pares) => {
    const s = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    const vx = [0, 0, 0], vy = [0, 0, 0];
    for (const p of pares) {
        const v = [p.px, p.py, 1];
        for (let i = 0; i < 3; i++) {
            for (let j = 0; j < 3; j++) s[i][j] += v[i] * v[j];
            vx[i] += v[i] * p.tx;
            vy[i] += v[i] * p.ty;
        }
    }
    const x = resolver3(s, vx), y = resolver3(s, vy);
    return x && y ? { a: x[0], c: x[1], e: x[2], b: y[0], d: y[1], f: y[2] } : null;
};

const TOLERANCIA_PT = 8;
const MIN_REFERENCIAS = 5;
const error = (m, p) => Math.hypot(m.a * p.px + m.c * p.py + m.e - p.tx, m.b * p.px + m.d * p.py + m.f - p.ty);

/**
 * Ubica una hoja sobre una página del formato. Devuelve la transformación (con `referencias`, las palabras que la
 * confirman) o null si no hay suficientes palabras en común. Determinista: el azar de RANSAC parte de una semilla fija.
 */
export const ubicar = (palabrasFoto, paginaPlantilla) => {
    const foto = unicas(palabrasFoto, 1);
    const pares = [];
    for (const [k, p] of foto) {
        const t = paginaPlantilla.palabras.get(k);
        if (t) pares.push({ px: p.x, py: p.y, tx: t.x, ty: t.y });
    }
    if (pares.length < MIN_REFERENCIAS) return null;
    let semilla = 12345;
    const azar = (n) => { semilla = (semilla * 1103515245 + 12345) % 2147483648; return semilla % n; };
    let mejores = [];
    for (let i = 0; i < 300; i++) {
        const tres = [azar(pares.length), azar(pares.length), azar(pares.length)];
        if (new Set(tres).size < 3) continue;
        const m = afin(tres.map((k) => pares.at(k)));
        if (!m) continue;
        const dentro = pares.filter((p) => error(m, p) < TOLERANCIA_PT);
        if (dentro.length > mejores.length) mejores = dentro;
    }
    if (mejores.length < MIN_REFERENCIAS) return null;
    const m = afin(mejores);
    if (!m) return null;
    const escala = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
    if (!(escala > 0.02 && escala < 20)) return null;
    return { ...m, referencias: mejores.length };
};

/** Máscara de lo impreso en el formato en blanco (1 = tinta), engrosada `radio` px para cubrir el error de alineación. */
export const mascaraImpresa = (datos, ancho, alto, radio = 6) => {
    const px = datos.data, n = ancho * alto;
    const base = new Uint8Array(n);
    for (let i = 0; i < n; i++) base[i] = px[i * 4] * 0.299 + px[i * 4 + 1] * 0.587 + px[i * 4 + 2] * 0.114 < 200 ? 1 : 0;
    // Engrosar en dos pasadas (filas y columnas): un cuadrado de lado 2·radio+1.
    const filas = new Uint8Array(n);
    for (let y = 0; y < alto; y++) {
        for (let x = 0; x < ancho; x++) {
            if (!base[y * ancho + x]) continue;
            for (let xx = Math.max(0, x - radio); xx <= Math.min(ancho - 1, x + radio); xx++) filas[y * ancho + xx] = 1;
        }
    }
    const mascara = new Uint8Array(n);
    for (let x = 0; x < ancho; x++) {
        for (let y = 0; y < alto; y++) {
            if (!filas[y * ancho + x]) continue;
            for (let yy = Math.max(0, y - radio); yy <= Math.min(alto - 1, y + radio); yy++) mascara[yy * ancho + x] = 1;
        }
    }
    return mascara;
};

/**
 * Deja solo lo escrito a mano en una zona (imageData RGBA, en su lugar): se borra lo que ya estaba impreso en el
 * formato (`impreso`, de mascaraImpresa: líneas, bordes, textos), el papel queda transparente y la tinta azul oscuro
 * (firma) o en grises (huella). Devuelve cuántos píxeles de tinta quedaron.
 */
export const limpiarTinta = (datos, ancho, alto, tipo, impreso = null) => {
    const px = datos.data, n = ancho * alto;
    const lum = new Float32Array(n);
    for (let i = 0; i < n; i++) lum[i] = px[i * 4] * 0.299 + px[i * 4 + 1] * 0.587 + px[i * 4 + 2] * 0.114;
    const papel = Float32Array.from(lum).sort().at(Math.floor(n * 0.75));
    const umbral = papel * 0.6;
    const tinta = new Uint8Array(n);
    for (let i = 0; i < n; i++) tinta[i] = lum[i] < umbral && !(impreso && impreso[i]) ? 1 : 0;
    let total = 0;
    for (let i = 0; i < n; i++) total += tinta[i];
    if (total < Math.max(80, n * 0.004)) return 0;
    for (let i = 0; i < n; i++) {
        if (!tinta[i]) { px[i * 4 + 3] = 0; continue; }
        const g = tipo === 'huella' ? Math.round(lum[i] * 0.6) : null;
        px[i * 4] = g ?? 11;
        px[i * 4 + 1] = g ?? 42;
        px[i * 4 + 2] = g ?? 85;
        px[i * 4 + 3] = Math.min(255, Math.round(255 * (1 - lum[i] / umbral) * 1.6 + 110));
    }
    return total;
};

const PX_POR_PT = 4;
/**
 * Recorta una zona del formato (pt) desde la foto ubicada y devuelve lo escrito a mano como PNG (data URL), o null si no
 * hay. `pagina` = la página del formato en blanco ({ imagen, ancho }), para restar lo que ya venía impreso.
 */
const recortar = async (imagenHoja, m, zona, pagina) => {
    const ancho = Math.max(1, Math.round(zona.ancho * PX_POR_PT)), alto = Math.max(1, Math.round(zona.alto * PX_POR_PT));
    const s = PX_POR_PT;
    // Lo impreso en el formato en blanco, en la misma zona y escala.
    const formato = await loadImage(pagina.imagen);
    const k = formato.width / pagina.ancho;
    const lienzoF = createCanvas(ancho, alto);
    const ctxF = lienzoF.getContext('2d');
    ctxF.fillStyle = '#fff';
    ctxF.fillRect(0, 0, ancho, alto);
    ctxF.drawImage(formato, zona.x * k, zona.y * k, zona.ancho * k, zona.alto * k, 0, 0, ancho, alto);
    const impreso = mascaraImpresa(ctxF.getImageData(0, 0, ancho, alto), ancho, alto);
    // La misma zona en la foto, llevada al formato con la transformación.
    const lienzo = createCanvas(ancho, alto);
    const ctx = lienzo.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, ancho, alto);
    ctx.setTransform(s * m.a, s * m.b, s * m.c, s * m.d, s * (m.e - zona.x), s * (m.f - zona.y));
    ctx.drawImage(await loadImage(imagenHoja), 0, 0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const datos = ctx.getImageData(0, 0, ancho, alto);
    if (!limpiarTinta(datos, ancho, alto, zona.tipo, impreso)) return null;
    ctx.putImageData(datos, 0, 0);
    return `data:image/png;base64,${lienzo.toBuffer('image/png').toString('base64')}`;
};

/**
 * Zonas de firma y huella de un formulario, en pt del formato: cada campo «firma» del esquema (alrededor de su línea,
 * con margen porque la firma suele salirse) y cada marca de `esquema.marcas` (su recuadro).
 */
export const zonasDe = (codigo) => {
    const e = ESQUEMAS[codigo];
    if (!e) return [];
    const zonas = [];
    for (const c of camposDe(e).filter((x) => x.tipo === 'firma')) {
        const p = Array.isArray(c.pdf) ? c.pdf.at(0) : c.pdf;
        if (!p) continue;
        const ancho = p.ancho ?? 150, alto = p.alto ?? 40;
        zonas.push({ clave: c.clave, tipo: 'firma', pagina: p.pagina ?? 0, x: p.x - ancho * 0.65, y: p.y - alto * 1.5, ancho: ancho * 1.3, alto: alto * 1.5 + 2 });
    }
    for (const mk of e.marcas ?? []) zonas.push({ clave: mk.clave, tipo: mk.tipo, pagina: mk.pagina, x: mk.x, y: mk.y, ancho: mk.ancho, alto: mk.alto });
    return zonas;
};

/**
 * Firmas y huellas de las hojas de UN formulario (resultados de leerHoja): cada hoja se ubica en la página del formato
 * que mejor le calza y de ahí se recortan sus zonas. Devuelve { firmas: { clave: dataURL }, ubicadas, hojas }.
 */
export const firmasDeHojas = async (codigo, hojas) => {
    const zonas = zonasDe(codigo);
    if (!zonas.length) return { firmas: {}, ubicadas: 0, hojas: hojas.length };
    const plantilla = await plantillaDe(codigo);
    const paginas = await paginasDe(codigo);
    if (!plantilla || !paginas) return { firmas: {}, ubicadas: 0, hojas: hojas.length };
    const firmas = {};
    let ubicadas = 0;
    for (const hoja of hojas) {
        let mejor = null, pagina = -1;
        plantilla.forEach((pag, i) => {
            const m = ubicar(hoja.palabras, pag);
            if (m && (!mejor || m.referencias > mejor.referencias)) { mejor = m; pagina = i; }
        });
        if (!mejor) continue;
        ubicadas++;
        for (const z of zonas.filter((x) => x.pagina === pagina && !firmas[x.clave])) {
            const url = await recortar(hoja.imagen, mejor, z, paginas.at(pagina));
            if (url) firmas[z.clave] = url;
        }
    }
    return { firmas, ubicadas, hojas: hojas.length };
};
