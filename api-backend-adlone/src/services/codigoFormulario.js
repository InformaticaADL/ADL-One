import { createRequire } from 'module';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { createWorker } from 'tesseract.js';
import logger from '../utils/logger.js';

// Revisa que las hojas escaneadas sean del formulario que se pidió: cada formulario de Recursos Humanos trae impreso en
// el encabezado «CÓDIGO: OI-FoGe/Rhu-16(…)». Se lee con OCR local (tesseract.js con los datos de idioma instalados con
// npm): las fotos NO salen del servidor, y solo se mira la franja de arriba de cada hoja, donde está el código.
//
// Regla: al menos una hoja debe mostrar el código esperado y ninguna puede mostrar el código de otro formulario.
// ESCANEO_VERIFICAR_CODIGO=0 apaga la revisión (si el OCR diera problemas en el servidor, el escaneo sigue funcionando).

const require = createRequire(import.meta.url);
const datosIngles = require('@tesseract.js-data/eng');

/**
 * Cómo se lee cada hoja: qué parte de arriba (fracción del alto) y a qué ancho se agranda. El encabezado ocupa ~20 % de
 * la hoja, pero en una foto la hoja no llena la imagen (queda mesa alrededor), por eso se toma el 40 %. Si no aparece
 * ningún código, se prueba de nuevo con otro tamaño (el OCR a veces lee mejor la misma imagen a otra escala).
 */
const INTENTOS = [{ franja: 0.4, ancho: 2000 }, { franja: 0.5, ancho: 2600 }];

export const verificacionActiva = () => process.env.ESCANEO_VERIFICAR_CODIGO !== '0';

let trabajador = null;
const lector = () => {
    // Un solo lector para todo el servidor (cargarlo toma ~1 s); tesseract encola las lecturas.
    trabajador ??= createWorker(datosIngles.code, 1, { langPath: datosIngles.langPath, gzip: datosIngles.gzip, cacheMethod: 'none' })
        .catch((e) => { trabajador = null; throw e; });
    return trabajador;
};

/** Cierra el lector (lo usan las pruebas para que el proceso termine). */
export const cerrarLector = async () => {
    const t = trabajador;
    trabajador = null;
    if (t) await (await t).terminate();
};

/** Franja superior de la foto, agrandada, como PNG para el OCR. */
const franjaSuperior = async (img, { franja, ancho }) => {
    const altoFranja = Math.max(1, Math.round(img.height * franja));
    const escala = Math.min(3, ancho / img.width);
    const w = Math.round(img.width * escala), h = Math.round(altoFranja * escala);
    const lienzo = createCanvas(w, h);
    const ctx = lienzo.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    // Sin pasar a gris ni umbralizar: tesseract ya lo hace mejor por su cuenta (probado con los formularios Rhu).
    ctx.drawImage(img, 0, 0, img.width, altoFranja, 0, 0, w, h);
    return lienzo.toBuffer('image/png');
};

// En los números el OCR a veces confunde letras parecidas: O→0, I/l/|→1, S→5, B→8, Z→2.
const DIGITO = { O: '0', o: '0', D: '0', I: '1', l: '1', '|': '1', i: '1', S: '5', s: '5', B: '8', Z: '2', z: '2' };

/**
 * Códigos Rhu que aparecen en un texto leído por OCR, como números («Rhu-16» → 16). Tolera lo que el OCR suele
 * cambiar: espacios, guion largo o ausente, «Rnu» por «Rhu» y letras parecidas a números.
 */
export const codigosEnTexto = (texto) => {
    const encontrados = new Set();
    const re = /R\s*[hn]\s*u\s*[-–—_.~:]?\s*([0-9OoDIl|iSsBZz]{1,2})(?![0-9])/gi;
    for (const m of String(texto || '').matchAll(re)) {
        const n = Number([...m[1]].map((c) => DIGITO[c] ?? c).join(''));
        if (Number.isInteger(n) && n > 0 && n < 100) encontrados.add(n);
    }
    return encontrados;
};

// Línea del encabezado: «CÓDIGO: OI-FoGe/Rhu-16(…)». El cuerpo de algunos formularios cita otros códigos
// («FoGe/Rhu-08/22/23» en el Rhu-09), por eso solo cuenta el código de la línea que dice CÓDIGO u «OI-FoGe».
const LINEA_ENCABEZADO = /C\W?[OÓÒ0]\W?D\W?[I1l|]\W?G\W?[O0]|O\s*[I1l|]\s*[-–—]\s*F\s*[o0]\s*G\s*e|F\s*[o0]\s*G\s*e\s*[/-]\s*R\s*[hn]\s*u/i;

/** Código del encabezado de una hoja (16 para «OI-FoGe/Rhu-16»), o null si no se ve. */
export const codigoEncabezado = (texto) => {
    for (const linea of String(texto || '').split('\n')) {
        if (!LINEA_ENCABEZADO.test(linea)) continue;
        const [n] = codigosEnTexto(linea);
        if (n !== undefined) return n;
    }
    return null;
};

/** «Rhu-16» → 16. */
const numeroDe = (codigo) => Number(String(codigo).match(/(\d{1,2})$/)?.[1]);

/**
 * Decide con el código de encabezado de cada hoja (null si no se vio): al menos una hoja con el código esperado y
 * ninguna con el de otro formulario. Las hojas sin encabezado (continuaciones) no cuentan ni a favor ni en contra.
 */
export const evaluar = (codigoEsperado, codigoPorHoja) => {
    const esperado = numeroDe(codigoEsperado);
    const leidos = codigoPorHoja.filter((n) => n !== null);
    const otros = [...new Set(leidos.filter((n) => n !== esperado))];
    const visto = leidos.includes(esperado);
    return { valido: visto && otros.length === 0, visto, otros };
};

/** Código del encabezado de una imagen ya cargada (16), probando las franjas de INTENTOS; null si no se ve. */
const codigoDeImagen = async (w, img) => {
    for (const intento of INTENTOS) {
        const { data } = await w.recognize(await franjaSuperior(img, intento));
        const codigo = codigoEncabezado(data.text);
        if (codigo !== null) return codigo;
    }
    return null;
};

/** Ancho al que se lleva una hoja completa para leerla (y en cuyos píxeles van las posiciones de sus palabras). */
const ANCHO_HOJA = 2000;

/**
 * Lee una hoja completa (buffer JPG/PNG): su código de encabezado y cada palabra con su posición. `imagen` es la hoja
 * llevada a ANCHO_HOJA px de ancho, y las posiciones de `palabras` (centro de cada palabra) están en sus píxeles. La usa la
 * carga por código para saber a qué formulario va la hoja y dónde está cada cosa (firmas, huellas).
 */
/** Imagen girada `grados` (90 o 270) como PNG. */
const girarImagen = (img, grados) => {
    const giroRecto = grados % 180 !== 0;
    const lienzo = createCanvas(giroRecto ? img.height : img.width, giroRecto ? img.width : img.height);
    const ctx = lienzo.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, lienzo.width, lienzo.height);
    ctx.translate(lienzo.width / 2, lienzo.height / 2);
    ctx.rotate((grados * Math.PI) / 180);
    ctx.drawImage(img, -img.width / 2, -img.height / 2);
    return lienzo.toBuffer('image/png');
};

export const leerHoja = async (buffer, { girar = true } = {}) => {
    const w = await lector();
    const original = await loadImage(buffer);
    const escala = Math.min(2.5, ANCHO_HOJA / original.width);
    const ancho = Math.round(original.width * escala), alto = Math.round(original.height * escala);
    const lienzo = createCanvas(ancho, alto);
    const ctx = lienzo.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, ancho, alto);
    ctx.drawImage(original, 0, 0, ancho, alto);
    const imagen = lienzo.toBuffer('image/png');
    const { data } = await w.recognize(imagen, {}, { blocks: true });
    const palabras = (data.blocks || [])
        .flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words)))
        .map((x) => ({ texto: x.text, x: (x.bbox.x0 + x.bbox.x1) / 2, y: (x.bbox.y0 + x.bbox.y1) / 2, conf: x.confidence }));
    // El código se busca primero en el texto de la hoja entera; si no aparece, en la franja de arriba agrandada.
    const codigo = codigoEncabezado(data.text) ?? await codigoDeImagen(w, original);
    // Hoja girada (escaneada de lado): sin código, se prueba el encabezado girado. Si aparece, la hoja se endereza.
    if (codigo === null && girar) {
        for (const grados of [90, 270, 180]) {
            const girada = girarImagen(original, grados);
            const cod = await leerHoja(girada, { girar: false });
            if (cod.codigo !== null) return { ...cod, enderezada: girada, rotacion: grados };
        }
    }
    return { imagen, ancho, alto, codigo, palabras };
};

/**
 * Lee el código de cada hoja (buffers JPG/PNG) y dice si el documento es el formulario esperado ('Rhu-16').
 * Si el OCR falla por algo del servidor, lanza el error (quien llama decide qué hacer).
 */
export const verificarCodigo = async (codigoEsperado, imagenes) => {
    const w = await lector();
    const porHoja = [];
    for (const buffer of imagenes) porHoja.push(await codigoDeImagen(w, await loadImage(buffer)));
    const r = evaluar(codigoEsperado, porHoja);
    logger.info(`[EscaneoRemoto] Código esperado ${codigoEsperado}: ${r.valido ? 'coincide' : 'NO coincide'} (encabezados leídos: ${porHoja.map((n) => n ?? '—').join(', ')})`);
    return r;
};

/**
 * Texto de la franja de arriba de una hoja (buffer JPG/PNG), donde va el encabezado. Prueba los tamaños de INTENTOS hasta
 * que `encontro(texto)` diga que ya se ve lo buscado; devuelve el último texto leído. Lo usa Revisión documental para
 * revisar el código de un formato nuevo (OI-FoGe-22, OI-FoMa-03…). En esos formatos el código va en una fila aparte bajo
 * el encabezado, entre bordes de tabla: si las franjas de siempre no lo muestran, se prueba una franja más angosta y
 * agrandada y, al final, la hoja entera.
 */
const INTENTOS_FORMATO = [...INTENTOS, { franja: 0.25, ancho: 3000 }, { franja: 1, ancho: 2000 }];
export const textoEncabezado = async (buffer, encontro = () => true) => {
    const w = await lector();
    const img = await loadImage(buffer);
    let texto = '';
    for (const intento of INTENTOS_FORMATO) {
        ({ data: { text: texto } } = await w.recognize(await franjaSuperior(img, intento)));
        if (encontro(texto)) break;
    }
    return texto;
};
